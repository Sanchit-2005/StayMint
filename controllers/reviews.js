const Review = require("../models/review");
const Listing = require("../models/listing");
const ExpressError = require("../utils/expressError");

exports.createNewReview = async (req, res) => {
  const { listing_id } = req.params;
  const review = await Review.create({ ...req.body.review, reviewAuthor: req.user._id });
  const result = await Listing.updateOne({ _id: listing_id }, { $push: { reviews: review._id } });
  if (!result.matchedCount) {
    await Review.deleteOne({ _id: review._id });
    throw new ExpressError(404, "Listing not found.");
  }
  req.flash("success", "Review posted.");
  res.redirect("/listings/" + listing_id);
};

exports.destroyReview = async (req, res) => {
  const { listing_id, review_id } = req.params;
  const result = await Listing.updateOne(
    { _id: listing_id, reviews: review_id },
    { $pull: { reviews: review_id } },
  );
  if (!result.modifiedCount) throw new ExpressError(404, "Review not found.");
  await Review.deleteOne({ _id: review_id, reviewAuthor: req.user._id });
  req.flash("success", "Review deleted.");
  res.redirect("/listings/" + listing_id);
};
