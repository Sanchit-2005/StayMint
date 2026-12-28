const Listing = require("../models/listing");
const Booking = require("../models/booking");
const User = require("../models/user");
const images = require("../cloudConfig");
const ExpressError = require("../utils/expressError");
const { today, MAX_NIGHTS } = require("../utils/stay");
const { refreshExpired } = require("./paymentsTracking");

const categories = Listing.schema.path("category").enumValues;

exports.index = async (req, res) => {
  const { category } = req.query;
  if (category && !categories.includes(category)) {
    throw new ExpressError(400, "Unknown listing category.");
  }
  const filter = category && category !== "All" ? { category } : {};
  const listingInfo = await Listing.find(filter);
  res.render("listings/index", { listingInfo });
};

exports.search = async (req, res) => {
  const { query } = req.query;
  if (query == null || query === "") return res.redirect("/listings");
  if (typeof query !== "string" || query.length > 150) {
    throw new ExpressError(400, "Enter one search term of up to 150 characters.");
  }
  const term = query.trim();
  if (!term) return res.redirect("/listings");
  const literal = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  const listingInfo = await Listing.find({
    $or: [{ title: literal }, { location: literal }, { country: literal }],
  });
  res.render("listings/index", { listingInfo, searchTerm: term });
};

exports.showListing = async (req, res) => {
  const listing = await Listing.findById(req.params.id)
    .populate({ path: "reviews", populate: { path: "reviewAuthor", select: "username" } })
    .populate("owner", "username");
  if (!listing) throw new ExpressError(404, "Listing not found.");
  const isFavorite = req.user?.favoriteListings.some((id) => id.equals(listing._id)) ?? false;
  res.render("listings/show", { listing, isFavorite });
};

exports.renderNewForm = (req, res) => res.render("listings/new", { categories });

exports.addNewListing = async (req, res) => {
  const image = await images.saveImage(req.file);
  try {
    const listing = new Listing({ ...req.body.listing, owner: req.user._id });
    if (image) listing.image = image;
    await listing.save();
  } catch (err) {
    await images.removeImage(image?.filename);
    throw err;
  }
  req.flash("success", "Listing added.");
  res.redirect("/listings");
};

exports.renderEditForm = (req, res) => {
  res.render("listings/edit", { listing: req.listing, categories });
};

exports.updateListing = async (req, res) => {
  const changes = req.body.listing;
  const image = await images.saveImage(req.file);
  if (image) changes.image = image;
  let previous;
  try {
    previous = await Listing.findOneAndUpdate(
      { _id: req.params.id, owner: req.user._id },
      { $set: changes },
      { runValidators: true },
    );
    if (!previous) throw new ExpressError(404, "Listing not found.");
  } catch (err) {
    await images.removeImage(image?.filename);
    throw err;
  }
  if (image) await images.removeImage(previous.image?.filename);
  req.flash("success", "Listing updated.");
  res.redirect("/listings/" + req.params.id);
};

exports.destroyListing = async (req, res) => {
  const listing = req.listing._id;
  await refreshExpired({ listing }, req.app.get("gateway"));
  if (
    await Booking.exists({
      listing,
      $or: [
        { paymentStatus: "pending" },
        { paymentStatus: "completed", checkOutDate: { $gt: new Date(today()) } },
      ],
    })
  ) {
    throw new ExpressError(
      409,
      "This listing has an active checkout or an upcoming or ongoing stay.",
    );
  }
  const removed = await Listing.findOneAndDelete({
    _id: listing,
    owner: req.user._id,
    __v: req.listing.__v ?? null,
  });
  if (!removed)
    throw new ExpressError(409, "The listing changed during deletion. Refresh and try again.");
  await images.removeImage(removed.image?.filename);
  req.flash("success", "Listing deleted.");
  res.redirect("/listings");
};

exports.renderBookingPage = async (req, res) => {
  const listingData = await Listing.findById(req.params.id);
  if (!listingData) throw new ExpressError(404, "Listing not found.");
  if (!(listingData.price >= 1))
    throw new ExpressError(409, "This stay has no valid nightly price.");
  res.render("listings/booking", { listingData, today: today(), maxNights: MAX_NIGHTS });
};

exports.favoriteListing = async (req, res) => {
  const listing = await Listing.findById(req.params.id).select("_id");
  if (!listing) throw new ExpressError(404, "Listing not found.");
  const id = listing._id;
  // Toggle once in MongoDB, even if two tabs update the same account.
  const user = await User.findByIdAndUpdate(
    req.user._id,
    [
      {
        $set: {
          favoriteListings: {
            $let: {
              vars: { current: { $ifNull: ["$favoriteListings", []] } },
              in: {
                $cond: [
                  { $in: [id, "$$current"] },
                  { $setDifference: ["$$current", [id]] },
                  { $concatArrays: ["$$current", [id]] },
                ],
              },
            },
          },
        },
      },
    ],
    { new: true },
  );
  if (!user) throw new ExpressError(401, "Please log in again.");
  const isFavorite = user.favoriteListings.some((saved) => saved.equals(id));
  res.json({
    success: true,
    isFavorite,
    message: isFavorite ? "Added to favorites" : "Removed from favorites",
  });
};

exports.showMyFavoriteListings = async (req, res) => {
  await req.user.populate("favoriteListings");
  res.render("listings/myFavoriteListings", { favoriteListings: req.user.favoriteListings });
};
