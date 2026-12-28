const ExpressError = require("./expressError");

const DAY = 86_400_000;
// Bound the number of nightly keys generated for a single checkout.
const MAX_NIGHTS = 365;

function today(now = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata" }).format(now);
}

function parseDay(value) {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(value);
    if (Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value) return date;
  }
  throw new ExpressError(400, "Enter valid check-in and check-out dates.");
}

function getStay(body = {}) {
  const checkInDate = parseDay(body.checkInDate);
  const checkOutDate = parseDay(body.checkOutDate);
  const count = (checkOutDate - checkInDate) / DAY;
  if (body.checkInDate < today() || count < 1 || count > MAX_NIGHTS) {
    throw new ExpressError(
      400,
      "Choose a stay of 1 to " + MAX_NIGHTS + " nights starting today or later.",
    );
  }
  const nights = Array.from({ length: count }, (_, i) => new Date(checkInDate.getTime() + i * DAY));
  return { checkInDate, checkOutDate, nights };
}

function amountInPaise(price, count) {
  const amount = Math.round(price * 100) * count;
  if (!Number.isSafeInteger(amount) || amount < 100) {
    throw new ExpressError(400, "Invalid booking amount.");
  }
  return amount;
}

module.exports = { today, getStay, amountInPaise, MAX_NIGHTS };
