const router = require("express").Router();
const payments = require("../controllers/paymentsTracking");
const { isLoggin, jsonRoute, validId } = require("../middleware");

router.param("id", validId);
router.post("/:id/payments", jsonRoute, isLoggin, payments.createOrder);
router.post("/verify-payment", jsonRoute, isLoggin, payments.verifyPayment);
router.get("/mybookings", isLoggin, payments.getUserBookings);

module.exports = router;
