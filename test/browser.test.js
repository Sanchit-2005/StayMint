const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

function page(elements = {}) {
  const messages = [];
  const redirects = [];
  const window = {
    alert: (message) => messages.push(message),
    location: { assign: (url) => redirects.push(url) },
  };
  const document = {
    querySelectorAll: () => [],
    getElementById: (id) => elements[id] || null,
  };
  const context = vm.createContext({ window, document });
  const load = (name) =>
    vm.runInContext(
      fs.readFileSync(path.resolve(__dirname, "../public/js", name), "utf8"),
      context,
    );
  load("script.js");
  return { load, context, messages, redirects };
}

function input(value = "") {
  return {
    value,
    get valueAsNumber() {
      return Date.parse(this.value);
    },
    addEventListener(name, fn) {
      this[name] = fn;
    },
  };
}

test("shared script runs without date fields, redirects expired favorite sessions and handles non-JSON responses", async () => {
  page();
  const favorite = { ...input(), dataset: { id: "abc" } };
  const { context, redirects, messages } = page({ favorite });
  context.fetch = async () => new Response("Login", { status: 401 });
  await favorite.click();
  assert.deepEqual(redirects, ["/login"]);
  context.fetch = async () => new Response("Unavailable", { status: 503 });
  await favorite.click();
  assert.match(messages[0], /server response/);
  assert.equal(favorite.disabled, false);
});

test("booking script calculates totals, enforces later checkout and prevents duplicate payments", async () => {
  const checkInDate = input("2032-02-28");
  checkInDate.min = checkInDate.value;
  const checkOutDate = input("2032-03-01");
  const totalPrice = {};
  const button = {};
  const bookingForm = {
    ...input(),
    dataset: { price: "125.25", id: "abc", limit: "365" },
    checkValidity: () => Boolean(checkOutDate.value && checkOutDate.value >= checkOutDate.min),
    reportValidity() {
      return this.checkValidity();
    },
    querySelector: () => button,
  };
  const { load, context, messages } = page({ checkInDate, checkOutDate, totalPrice, bookingForm });
  load("booking.js");
  assert.equal(checkOutDate.min, "2032-02-29");
  assert.equal(totalPrice.textContent, "\u20b9250.5");
  checkInDate.value = "2032-03-01";
  checkInDate.change();
  assert.equal(checkOutDate.value, "");
  assert.equal(totalPrice.textContent, "\u20b90");
  checkOutDate.value = "2032-03-03";
  checkOutDate.change();
  const event = { preventDefault() {} };
  await bookingForm.submit(event);
  assert.match(messages[0], /Checkout could not load/);
  let options;
  context.window.Razorpay = class {
    constructor(params) {
      options = params;
    }
    open() {}
  };
  let submits = 0;
  context.fetch = async (url, params) => {
    submits++;
    assert.equal(JSON.parse(params.body).expectedAmount, 25050);
    return Response.json({ success: true, id: "order", amount: 25050, currency: "INR" });
  };
  await Promise.all([bookingForm.submit(event), bookingForm.submit(event)]);
  assert.equal(submits, 1);
  assert.equal(options.order_id, "order");
  options.modal.ondismiss();
  assert.equal(button.disabled, false);
});
