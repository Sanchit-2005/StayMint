const Listing = require("../models/listing");
const Booking = require("../models/booking");
const ExpressError = require("../utils/expressError");
const { getStay, amountInPaise } = require("../utils/stay");
const { requireGateway } = require("../paymentGateway");

const HOLD_MS = 15 * 60 * 1000;
const unavailable = () =>
  new ExpressError(409, "This stay is already booked or held for checkout on those dates.");

async function release(booking) {
  await Booking.updateOne(
    { _id: booking._id, paymentStatus: "pending", orderId: booking.orderId ?? null },
    { $set: { paymentStatus: "failed" }, $unset: { nights: 1, holdUntil: 1 } },
  );
}

async function confirm(booking, payment) {
  if (
    payment.order_id !== booking.orderId ||
    payment.amount !== booking.amount ||
    payment.currency !== "INR" ||
    payment.status !== "captured" ||
    payment.amount_refunded > 0
  ) {
    throw new ExpressError(400, "The payment does not match this booking.");
  }
  const confirmed = await Booking.findOneAndUpdate(
    { _id: booking._id, paymentStatus: "pending" },
    {
      $set: { paymentStatus: "completed", paymentId: payment.id, paymentType: payment.method },
      $unset: { holdUntil: 1 },
    },
    { new: true },
  );
  if (
    !confirmed &&
    !(await Booking.exists({
      _id: booking._id,
      paymentStatus: "completed",
      paymentId: payment.id,
    }))
  ) {
    throw new ExpressError(
      409,
      "Unable to confirm this stay. Please keep your payment reference and contact support.",
    );
  }
}

// Recover successful payments when the checkout tab closed before verification.
// Never release a hold if the gateway is unreachable or a payment is in flight.
async function refresh(booking, gateway) {
  const expired = booking.holdUntil <= new Date();
  if (!booking.orderId) {
    if (expired) await release(booking);
    return;
  }
  let payments;
  try {
    payments = await requireGateway(gateway).getPayments(booking.orderId);
  } catch {
    return;
  }
  if (!Array.isArray(payments)) return;
  const captured = payments.find((item) => item.status === "captured" && !item.amount_refunded);
  if (captured) return confirm(booking, captured);
  if (expired && payments.every((item) => ["failed", "refunded"].includes(item.status))) {
    await release(booking);
  }
}

async function refreshExpired(filter, gateway) {
  const expired = await Booking.find({
    ...filter,
    paymentStatus: "pending",
    holdUntil: { $lte: new Date() },
  });
  for (const booking of expired) await refresh(booking, gateway);
}

function sendOrder(res, booking, key) {
  res.json({
    success: true,
    key,
    id: booking.orderId,
    amount: booking.amount,
    currency: "INR",
    timeout: Math.max(1, Math.floor((booking.holdUntil - Date.now()) / 1000)),
  });
}

exports.createOrder = async (req, res) => {
  const stay = getStay(req.body);
  const gateway = requireGateway(req.app.get("gateway"));
  const listing = await Listing.findById(req.params.id);
  if (!listing) throw new ExpressError(404, "Listing not found.");
  const amount = amountInPaise(listing.price, stay.nights.length);
  if (req.body.expectedAmount !== undefined && req.body.expectedAmount !== amount) {
    throw new ExpressError(
      409,
      "The nightly rate has changed. Refresh the page to see the new total.",
    );
  }
  const overlap = {
    listing: listing._id,
    checkInDate: { $lt: stay.checkOutDate },
    checkOutDate: { $gt: stay.checkInDate },
  };
  await refreshExpired(overlap, gateway);
  const existing = await Booking.findOne({ ...overlap, paymentStatus: { $ne: "failed" } });
  if (existing) {
    // A guest can reopen a dismissed checkout without creating a second order.
    if (
      existing.paymentStatus === "pending" &&
      existing.orderId &&
      existing.user.equals(req.user._id) &&
      existing.holdUntil > Date.now() &&
      existing.amount === amount &&
      +existing.checkInDate === +stay.checkInDate &&
      +existing.checkOutDate === +stay.checkOutDate
    ) {
      return sendOrder(res, existing, gateway.key);
    }
    throw unavailable();
  }

  const booking = new Booking({
    ...stay,
    listing: listing._id,
    listingTitle: listing.title,
    user: req.user._id,
    amount,
    holdUntil: new Date(Date.now() + HOLD_MS),
  });
  try {
    await booking.save();
  } catch (err) {
    // Two requests can both pass the overlap check. The unique nightly index decides.
    if (err.code === 11000) throw unavailable();
    throw err;
  }

  // Invalidate a concurrent deletion that checked availability before this hold was saved.
  const reserved = await Listing.updateOne(
    { _id: listing._id, price: listing.price },
    { $inc: { __v: 1 } },
  );
  if (!reserved.matchedCount) {
    await release(booking);
    throw new ExpressError(409, "The listing changed. Refresh the page before booking.");
  }
  let order;
  try {
    order = await gateway.createOrder({ amount, currency: "INR", receipt: booking.id });
    if (!order.id || Number(order.amount) !== amount || order.currency !== "INR") {
      throw new Error("Inconsistent payment order");
    }
  } catch {
    await release(booking);
    throw new ExpressError(502, "Could not start checkout. Please try again.");
  }
  const pending = await Booking.findOneAndUpdate(
    { _id: booking._id, paymentStatus: "pending", holdUntil: { $gt: new Date() } },
    { $set: { orderId: order.id } },
    { new: true },
  );
  if (!pending) throw unavailable();
  sendOrder(res, pending, gateway.key);
};

exports.verifyPayment = async (req, res) => {
  const gateway = requireGateway(req.app.get("gateway"));
  const {
    razorpay_order_id: orderId,
    razorpay_payment_id: paymentId,
    razorpay_signature: signature,
  } = req.body || {};
  if (
    ![orderId, paymentId, signature].every(
      (s) => typeof s === "string" && s.length > 0 && s.length <= 128,
    )
  ) {
    throw new ExpressError(400, "Missing or invalid payment details.");
  }
  const booking = await Booking.findOne({ orderId, user: req.user._id });
  if (!booking || !gateway.verify(booking.orderId, paymentId, signature)) {
    throw new ExpressError(400, "Payment verification failed.");
  }
  if (booking.paymentStatus === "completed" && booking.paymentId === paymentId) {
    return res.json({ success: true });
  }
  if (booking.paymentStatus !== "pending") {
    throw new ExpressError(409, "Checkout has ended. Check My Bookings before paying again.");
  }
  let payment;
  try {
    payment = await gateway.getPayment(paymentId);
  } catch {
    throw new ExpressError(502, "Could not check payment. Open My Bookings before paying again.");
  }
  if (payment.id !== paymentId) throw new ExpressError(400, "Invalid payment reference.");
  if (payment.status === "authorized") {
    return res
      .status(202)
      .json({
        success: false,
        pending: true,
        message: "Payment is processing. Check My Bookings for updates.",
      });
  }
  await confirm(booking, payment);
  req.flash("success", "Payment successful. Your stay is confirmed.");
  res.json({ success: true });
};

exports.getUserBookings = async (req, res) => {
  const user = req.user._id;
  const pending = await Booking.find({
    user,
    paymentStatus: "pending",
    holdUntil: { $exists: true },
  });
  for (const booking of pending) await refresh(booking, req.app.get("gateway"));
  const bookings = await Booking.find({ user, paymentStatus: { $ne: "failed" } })
    .sort({ createdAt: -1 })
    .populate("listing", "title");
  res.render("bookings/index", { bookings });
};

exports.refreshExpired = refreshExpired;
