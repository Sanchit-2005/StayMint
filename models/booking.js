const mongoose = require("mongoose");
const { Schema } = mongoose;

const bookingSchema = new Schema({
  listing: { type: Schema.Types.ObjectId, ref: "Listing", required: true },
  listingTitle: String,
  user: { type: Schema.Types.ObjectId, ref: "User", required: true },
  checkInDate: { type: Date, required: true },
  checkOutDate: { type: Date, required: true },
  createdAt: { type: Date, default: Date.now },
  paymentStatus: {
    type: String,
    enum: ["pending", "completed", "failed"],
    default: "pending",
  },
  paymentType: String,
  amount: Number, // INR in paise, fixed when the guest starts checkout
  orderId: { type: String, unique: true, sparse: true },
  paymentId: { type: String, unique: true, sparse: true },
  holdUntil: Date,
  nights: { type: [Date], default: undefined },
});

// Each night can belong to only one active checkout or confirmed booking.
// Pre-existing bookings lack nightly keys and are checked by date range.
bookingSchema.index(
  { listing: 1, nights: 1 },
  {
    unique: true,
    partialFilterExpression: { nights: { $exists: true } },
  },
);
bookingSchema.index({ user: 1, createdAt: -1 });

module.exports = mongoose.model("Booking", bookingSchema);
