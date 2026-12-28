const mongoose = require("mongoose");
const Schema = mongoose.Schema;
const Review = require("./review.js");
const User = require("./user");
const ListingSchema = new Schema({
  title: {
    type: String,
    required: true,
  },
  description: {
    type: String,
  },
  price: {
    type: Number,
    min: 1,
    required: true,
  },
  image: {
    filename: {
      type: String,
    },
    url: {
      type: String,
      default:
        "https://images.unsplash.com/photo-1571896349842-33c89424de2d?auto=format&fit=crop&w=1000&q=75",
    },
  },
  location: {
    type: String,
  },
  country: {
    type: String,
  },

  reviews: [
    {
      type: Schema.Types.ObjectId,
      ref: "Review",
    },
  ],

  owner: {
    type: Schema.Types.ObjectId,
    ref: "User",
  },
  category: {
    type: String,
    enum: [
      "Trending",
      "Beach",
      "Mountain",
      "Surfing",
      "Iconic Cities",
      "OMG",
      "Bed_Brakfast",
      "Arctic",
      "Tiny House",
      "Top of world",
      "Amazing Pool",
      "All",
    ],
    default: "Trending",
  },
});

ListingSchema.post("findOneAndDelete", async (listing) => {
  if (listing) {
    await Promise.all([
      Review.deleteMany({ _id: { $in: listing.reviews } }),
      User.updateMany(
        { favoriteListings: listing._id },
        { $pull: { favoriteListings: listing._id } },
      ),
    ]);
  }
});

const Listing = mongoose.model("Listing", ListingSchema);
module.exports = Listing;
