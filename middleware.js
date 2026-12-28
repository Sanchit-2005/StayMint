const mongoose = require("mongoose");
const Listing = require("./models/listing");
const Review = require("./models/review");
const { schema, reviewJoiSchema } = require("./JoiSchema");
const ExpressError = require("./utils/expressError");

exports.jsonRoute = (req, res, next) => {
  res.locals.jsonRoute = true;
  next();
};

exports.validId = (req, res, next, id) => {
  if (!mongoose.isObjectIdOrHexString(id)) {
    throw new ExpressError(404, "Page not found.");
  }
  next();
};

exports.isLoggin = (req, res, next) => {
  if (req.isAuthenticated()) return next();

  // After login, return to a page the browser can open with GET.
  const { id, listing_id } = req.params;
  let destination = "/listings";
  if (req.method === "GET") destination = req.originalUrl;
  else if (listing_id || id) destination = "/listings/" + (listing_id || id);
  if (req.path.endsWith("/payments")) destination = "/listings/book/" + id;
  if (req.path === "/verify-payment") destination = "/listings/mybookings";
  req.session.redirectTo = destination;
  req.flash("fail", "Please log in to continue.");
  if (res.locals.jsonRoute || req.is("application/json")) {
    return res.status(401).json({ success: false, message: "Please log in to continue." });
  }
  res.redirect("/login");
};

exports.saveRedirectTo = (req, res, next) => {
  const destination = req.session.redirectTo;
  if (destination && /^\/listings(?:[/?]|$)/.test(destination)) {
    res.locals.redirectTo = destination;
  }
  next();
};

exports.checkOwner = async (req, res, next) => {
  const listing = await Listing.findById(req.params.id);
  if (!listing) throw new ExpressError(404, "Listing not found.");
  if (!listing.owner?.equals(req.user._id)) {
    throw new ExpressError(403, "Only the host can change this listing.");
  }
  req.listing = listing;
  next();
};

function validate(schema) {
  return (req, res, next) => {
    const { error, value } = schema.validate(req.body);
    if (error) throw new ExpressError(400, error.message);
    req.body = value;
    next();
  };
}

exports.validateListing = validate(schema);
exports.validateReview = validate(reviewJoiSchema);

exports.checkReviewAuthor = async (req, res, next) => {
  const { listing_id, review_id } = req.params;
  const review = await Review.findById(review_id);
  if (!review || !(await Listing.exists({ _id: listing_id, reviews: review_id }))) {
    throw new ExpressError(404, "Review not found for this listing.");
  }
  if (!review.reviewAuthor?.equals(req.user._id)) {
    throw new ExpressError(403, "Only the author can delete this review.");
  }
  next();
};
