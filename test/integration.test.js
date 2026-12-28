const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const { once } = require("node:events");
const { spawn } = require("node:child_process");
const mongoose = require("mongoose");
const { start } = require("../app");
const Listing = require("../models/listing");
const Booking = require("../models/booking");
const Review = require("../models/review");
const User = require("../models/user");
const images = require("../cloudConfig");
const { today } = require("../utils/stay");

// Always use a new temporary MongoDB directory. Never read the app's .env or use Atlas.
function findMongo() {
  if (process.env.MONGOD_PATH) return process.env.MONGOD_PATH;
  const dirs = process.env.PATH.split(path.delimiter);
  const home = path.join(process.env.ProgramFiles || "C:/Program Files", "MongoDB", "Server");
  if (process.platform === "win32" && fs.existsSync(home)) {
    for (const v of fs.readdirSync(home).sort().reverse()) dirs.push(path.join(home, v, "bin"));
  }
  return dirs
    .map((dir) => path.join(dir, process.platform === "win32" ? "mongod.exe" : "mongod"))
    .find((file) => fs.existsSync(file));
}

const mongod = findMongo();
let server, db, dir, baseUrl;
let orderNumber = 0;
const payments = new Map();
const fakeGateway = {
  key: "test-key",
  async createOrder(options) {
    return { ...options, id: "order_" + ++orderNumber };
  },
  verify(order, payment, signature) {
    return signature === order + "|" + payment;
  },
  async getPayment(id) {
    return payments.get(id);
  },
  async getPayments(id) {
    return [...payments.values()].filter((p) => p.order_id === id);
  },
};
const day = (offset) => new Date(+new Date(today()) + offset * 86400000).toISOString().slice(0, 10);
const stay = (start, end) => ({ checkInDate: day(start), checkOutDate: day(end) });

before(async () => {
  if (!mongod) return;
  const probe = net.createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const port = probe.address().port;
  probe.close();
  await once(probe, "close");
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "staymint-test-"));
  db = spawn(
    mongod,
    [
      "--bind_ip",
      "127.0.0.1",
      "--port",
      String(port),
      "--dbpath",
      dir,
      "--wiredTigerCacheSizeGB",
      "0.25",
    ],
    { windowsHide: true },
  );
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Temporary MongoDB startup timed out")), 15000);
    db.on("error", reject);
    db.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error("mongod exited " + code));
    });
    db.stdout.on("data", (chunk) => {
      if (chunk.toString().includes("Waiting for connections")) {
        clearTimeout(timer);
        resolve();
      }
    });
  });
  server = await start({
    host: "127.0.0.1",
    gateway: fakeGateway,
    env: {
      PORT: 0,
      SECRET: "only-for-the-temporary-test-server",
      ATLASDB_URL: "mongodb://127.0.0.1:" + port + "/staymint_test",
    },
  });
  baseUrl = "http://127.0.0.1:" + server.address().port;
});

after(async () => {
  if (server) {
    server.close();
    await once(server, "close");
  }
  await mongoose.disconnect();
  if (db?.pid && db.exitCode === null && !db.signalCode) {
    const stopped = once(db, "exit");
    db.kill();
    await stopped;
  }
  if (dir) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 4 });
});

function browser() {
  let cookie = "";
  return async (url, body, status = 200) => {
    const headers = { cookie };
    if (body && !(body instanceof URLSearchParams || body instanceof FormData)) {
      body = JSON.stringify(body);
      headers["Content-Type"] = "application/json";
    }
    const response = await fetch(baseUrl + url, {
      headers,
      redirect: "manual",
      method: body ? "POST" : "GET",
      body,
    });
    if (response.headers.has("set-cookie"))
      cookie = response.headers.get("set-cookie").split(";")[0];
    const text = await response.text();
    if (status)
      assert.equal(
        response.status,
        status,
        url + " returned " + response.status + " " + text.slice(-900),
      );
    return {
      status: response.status,
      text,
      location: response.headers.get("location"),
      data: response.headers.get("content-type")?.includes("json") ? JSON.parse(text) : undefined,
    };
  };
}
const listing = {
  title: "Pune [Lake]",
  description: "Hotel",
  price: "123.45",
  location: "Pune",
  category: "Beach",
  country: "India",
};
function form(fields = {}) {
  const data = new FormData();
  for (const [k, v] of Object.entries({ ...listing, ...fields })) data.set("listing[" + k + "]", v);
  return data;
}
const credentials = (name) =>
  new URLSearchParams({ username: name, email: name + "@example.com", password: "test-password" });
const authenticated = async (name) => {
  const client = browser();
  await client("/signup", credentials(name), 302);
  return client;
};
const integration = (name, fn) =>
  test(name, { skip: !mongod && "Install mongod or set MONGOD_PATH" }, fn);

integration("empty catalog, public pages and error status codes", async () => {
  const get = browser();
  assert.equal((await get("/", null, 302)).location, "/listings");
  assert.match((await get("/listings")).text, /No listings found/);
  const publicPage = await fetch(baseUrl + "/listings");
  assert.equal(publicPage.headers.get("set-cookie"), null);
  await publicPage.text();
  await get("/signup");
  await get("/login");
  await get("/listings/bad-id", null, 404);
  await get("/listings/" + new mongoose.Types.ObjectId(), null, 404);
  await get("/unknown", null, 404);
  await get("/listings?category=unknown", null, 400);
  await get("/listings/search?query=a&query=b", null, 400);
  for (const url of ["/js/booking.js", "/js/script.js", "/CSS/style.css"]) await get(url);
});

integration("signup, logout, failed login and return to a protected page", async () => {
  const client = browser();
  assert.equal((await client("/listings/new", null, 302)).location, "/login");
  assert.equal((await client("/signup", credentials("host"), 302)).location, "/listings/new");
  await client("/listings/new");
  await client("/logout", {}, 302);
  await client("/login", { username: [], password: "x" }, 302);
  assert.match((await client("/login")).text, /Enter your username and password/);
  await client("/listings/mybookings", null, 302);
  await client("/login", new URLSearchParams({ username: "host", password: "wrong" }), 302);
  assert.equal((await client("/login", credentials("host"), 302)).location, "/listings/mybookings");
  assert.match((await client("/listings/mybookings")).text, /no bookings yet/);
  const other = browser();
  assert.equal((await other("/signup", credentials("host"), 302)).location, "/signup");
  assert.match((await other("/signup")).text, /already taken/);
});

integration("multipart listing create, edit, search, ownership and delete", async (t) => {
  const client = await authenticated("owner");
  const other = await authenticated("guest");
  await client("/listings", form({ category: "bad" }), 400);
  await client("/listings", form({ price: "0" }), 400);
  await client("/listings", form({ title: "  " }), 400);
  const invalid = form();
  invalid.set("listing[image]", new Blob(["invalid"], { type: "text/plain" }), "bad.txt");
  await client("/listings", invalid, 400);
  await client("/listings", form(), 302);
  const hotel = await Listing.findOne({ title: listing.title });
  const url = "/listings/" + hotel.id;
  assert.ok(hotel.image.url);
  assert.match((await client("/listings/edit/" + hotel.id)).text, /"Beach" selected/);
  assert.match((await client("/listings/search?query=%5B")).text, /Pune/);
  assert.match((await client("/listings/search?query=.%2A")).text, /No listings/);
  assert.match((await client("/listings?category=All")).text, /Pune/);
  assert.match((await client("/listings?category=Arctic")).text, /No listings/);
  await other(url + "?_method=PATCH", form({ price: 5 }), 403);
  await other(url + "?_method=DELETE", {}, 403);
  await browser()(url + "?_method=DELETE", new URLSearchParams(), 302);
  assert.equal((await Listing.findById(hotel.id)).price, 123.45);
  const edit = form({ price: 990 });
  edit.set("listing[image]", new Blob(["photo"], { type: "image/png" }), "photo.png");
  const mock = t.mock.method(
    images,
    "saveImage",
    async (file) => file && { filename: "test", url: "https://example.com/test.png" },
  );
  await client(url + "?_method=PATCH", edit, 302);
  assert.equal(mock.mock.callCount(), 1);
  await client(url + "?_method=PATCH", form({ price: 991 }), 302);
  const saved = await Listing.findById(hotel.id);
  assert.equal(saved.price, 991);
  assert.equal(saved.image.filename, "test");
  assert.match((await client(url)).text, /Delete this listing/);
  assert.doesNotMatch((await other(url)).text, /Delete this listing/);
  await client(url + "?_method=DELETE", {}, 302);
  await client(url, null, 404);
});

async function makeHotel(name) {
  const host = await authenticated(name);
  const owner = await User.findOne({ username: name });
  const hotel = await Listing.create({ ...listing, owner: owner._id });
  return { host, hotel, url: "/listings/" + hotel.id };
}

integration("favorites prompt login, toggle correctly and follow listing deletion", async () => {
  const { hotel, host, url } = await makeHotel("favoriteHost");
  const path = "/listings/favorite/" + hotel.id;
  const guest = browser();
  const response = await guest(path, {}, 401);
  assert.equal(response.data.success, false);
  assert.equal((await guest("/signup", credentials("favoriteGuest"), 302)).location, url);
  assert.equal((await guest(path, {})).data.isFavorite, true);
  assert.match((await guest(url)).text, /aria-pressed="true"/);
  assert.match((await guest("/listings/showMyFavorite")).text, /Pune/);
  assert.equal((await guest(path, {})).data.isFavorite, false);
  assert.match((await guest("/listings/showMyFavorite")).text, /No favorite/);
  await guest(path, {});
  await host(url + "?_method=DELETE", {}, 302);
  assert.equal((await User.findOne({ username: "favoriteGuest" })).favoriteListings.length, 0);
  await guest(path, {}, 404);
});

integration("review author, parent listing, rating and deletion checks", async () => {
  const { host, hotel, url } = await makeHotel("reviewHost");
  const guest = await authenticated("reviewGuest");
  const endpoint = url + "/reviews";
  const valid = new URLSearchParams({ "review[rating]": 4, "review[comment]": "Loved it!" });
  await guest(endpoint, { review: { rating: 2.5, comment: "ok" } }, 400);
  await guest(endpoint, { review: { rating: 4, comment: "   " } }, 400);
  await guest("/listings/" + new mongoose.Types.ObjectId() + "/reviews", valid, 404);
  assert.equal(await Review.countDocuments(), 0);
  await guest(endpoint, valid, 302);
  const review = await Review.findOne();
  assert.match((await guest(url)).text, /Loved it!/);
  const suffix = "/reviews/" + review.id + "?_method=DELETE";
  await host(url + suffix, {}, 403);
  await guest("/listings/" + new mongoose.Types.ObjectId() + suffix, {}, 404);
  await guest(url + suffix, {}, 302);
  await guest(url + suffix, {}, 404);
  assert.equal((await Listing.findById(hotel.id)).reviews.length, 0);
  await guest(endpoint, valid, 302);
  await host(url + "?_method=DELETE", {}, 302);
  assert.equal(await Review.countDocuments(), 0);
});

function paymentFor(order, status = "captured") {
  const id = "pay_" + order.id;
  payments.set(id, {
    id,
    status,
    order_id: order.id,
    amount: order.amount,
    currency: "INR",
    method: "card",
  });
  return {
    razorpay_payment_id: id,
    razorpay_order_id: order.id,
    razorpay_signature: order.id + "|" + id,
  };
}
const verify = "/listings/verify-payment";

integration("orders use server rates, calendar days and the signed-in guest", async () => {
  const { host, hotel, url } = await makeHotel("bookingHost");
  const guest = await authenticated("bookingGuest");
  const page = await guest("/listings/book/" + hotel.id);
  assert.match(page.text, /bookingGuest@example.com/);
  assert.doesNotMatch(page.text, /bookingHost@example.com/);
  const endpoint = url + "/payments";
  await browser()(endpoint, stay(0, 1), 401);
  await guest(endpoint, stay(-1, 1), 400);
  await guest(endpoint, stay(1, 1), 400);
  await guest(endpoint, stay(2, 1), 400);
  await guest(endpoint, stay(1, 367), 400);
  const dates = stay(1, 4);
  const order = (await guest(endpoint, { ...dates, amount: 1 })).data;
  assert.equal(order.amount, 37035);
  assert.equal((await guest(endpoint, dates)).data.id, order.id);
  await host(endpoint, dates, 409);
  await host(url + "?_method=DELETE", {}, 409);
  const receipt = paymentFor(order);
  await host(verify, receipt, 400);
  await guest(verify, { ...receipt, razorpay_signature: "incorrect" }, 400);
  const payment = payments.get(receipt.razorpay_payment_id);
  payment.amount = 1;
  await guest(verify, receipt, 400);
  payment.amount = order.amount;
  assert.equal((await Booking.findOne({ orderId: order.id })).paymentStatus, "pending");
  const result = await guest(verify, {
    ...receipt,
    listingId: new mongoose.Types.ObjectId(),
    ...stay(20, 30),
  });
  assert.equal(result.data.success, true);
  await guest(verify, receipt);
  const bookings = await Booking.find({ orderId: order.id });
  assert.equal(bookings.length, 1);
  assert.equal(bookings[0].listing.toString(), hotel.id);
  assert.equal(bookings[0].checkInDate.toISOString().slice(0, 10), dates.checkInDate);
  assert.equal(bookings[0].paymentStatus, "completed");
  assert.equal(bookings[0].paymentType, "card");
  assert.match((await guest("/listings/mybookings")).text, /completed/);
  assert.doesNotMatch((await host("/listings/mybookings")).text, /completed/);
  await host(endpoint, stay(3, 5), 409);
  await host(endpoint, stay(4, 5));
});

integration("overlapping requests from different guests reserve at most one stay", async () => {
  const { host, url } = await makeHotel("raceHost");
  const guest = await authenticated("raceGuest");
  const path = url + "/payments";
  const results = await Promise.all([host(path, stay(0, 3), null), guest(path, stay(1, 4), null)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const { data: order } = results.find((r) => r.status === 200);
  const callback = paymentFor(order);
  const winner = results[0].status === 200 ? host : guest;
  await Promise.all([winner(verify, callback), winner(verify, callback)]);
  assert.equal(await Booking.countDocuments({ orderId: order.id, paymentStatus: "completed" }), 1);
});

integration("expired holds release, service failures and missed callbacks recover", async (t) => {
  const { host, url } = await makeHotel("recoveryHost");
  const guest = await authenticated("recoveryGuest");
  const path = url + "/payments";
  const create = t.mock.method(fakeGateway, "createOrder", async () => {
    throw new Error("private details");
  });
  const error = await guest(path, stay(0, 1), 502);
  assert.doesNotMatch(error.text, /private details/);
  create.mock.restore();
  const old = (await guest(path, stay(0, 1))).data;
  await Booking.updateOne({ orderId: old.id }, { holdUntil: new Date(0) });
  const outage = t.mock.method(fakeGateway, "getPayments", async () => {
    throw new Error("offline");
  });
  await host(path, stay(0, 1), 409);
  outage.mock.restore();
  const order = (await host(path, stay(0, 1))).data;
  const receipt = paymentFor(order, "authorized");
  await host(verify, receipt, 202);
  await Booking.updateOne({ orderId: order.id }, { holdUntil: new Date(0) });
  await guest(path, stay(0, 1), 409);
  payments.get(receipt.razorpay_payment_id).status = "captured";
  assert.match((await host("/listings/mybookings")).text, /completed/);
  await guest(path, stay(0, 1), 409);
});

integration(
  "missing references and old records remain readable and block date conflicts",
  async () => {
    const { hotel, host, url } = await makeHotel("legacyHost");
    const guest = await authenticated("legacyGuest");
    const user = await User.findOne({ username: "legacyGuest" });
    await Booking.create({
      user: user._id,
      listing: hotel._id,
      ...stay(0, 3),
      paymentStatus: "completed",
    });
    await guest(url + "/payments", stay(2, 4), 409);
    await host(url + "?_method=DELETE", {}, 409);
    await Booking.create({
      user: user._id,
      listing: new mongoose.Types.ObjectId(),
      ...stay(-4, -3),
      paymentStatus: "completed",
    });
    assert.match((await guest("/listings/mybookings")).text, /Listing no longer available/);
    const review = await Review.create({
      comment: "Great",
      rating: 5,
      reviewAuthor: new mongoose.Types.ObjectId(),
    });
    await Listing.updateOne(
      { _id: hotel._id },
      { owner: new mongoose.Types.ObjectId(), reviews: [review._id] },
    );
    const page = (await guest(url)).text;
    assert.match(page, /Former guest/);
    assert.match(page, /Unavailable host/);
  },
);

integration("seeding is repeatable and preserves an existing host's changes", async () => {
  const seed = require("../init");
  const data = require("../init/data").data;
  await authenticated("sampleHost");
  await assert.rejects(seed("nonexistent"), /Choose an existing host/);
  const previous = await Listing.countDocuments();
  assert.equal(await seed("sampleHost"), data.length);
  const first = await Listing.findOne({ title: data[0].title }).populate("owner");
  assert.equal(first.owner.username, "sampleHost");
  await Listing.updateOne({ _id: first._id }, { price: 456 });
  assert.equal(await seed("sampleHost"), 0);
  assert.equal((await Listing.findById(first._id)).price, 456);
  assert.equal(await Listing.countDocuments(), previous + data.length);
});

integration(
  "nightly index protects concurrent writes and checkout accepts the next guest's arrival",
  async () => {
    const { getStay } = require("../utils/stay");
    const { hotel } = await makeHotel("nightHost");
    const base = { listing: hotel._id, user: hotel.owner };
    await Booking.create({ ...base, ...getStay(stay(1, 3)) });
    await assert.rejects(Booking.create({ ...base, ...getStay(stay(2, 4)) }), { code: 11000 });
    await Booking.create({ ...base, ...getStay(stay(3, 5)) });
  },
);

integration("stale prices and listing deletion during a checkout are rejected", async (t) => {
  const { host, hotel, url } = await makeHotel("priceHost");
  const guest = await authenticated("priceGuest");
  await guest(url + "/payments", { ...stay(1, 2), expectedAmount: 10 }, 409);
  assert.equal(await Booking.countDocuments({ listing: hotel._id }), 0);
  const original = Listing.findOneAndDelete.bind(Listing);
  t.mock.method(Listing, "findOneAndDelete", async (filter) => {
    await guest(url + "/payments", { ...stay(1, 2), expectedAmount: 12345 });
    return original(filter);
  });
  await host(url + "?_method=DELETE", {}, 409);
  assert.ok(await Listing.exists({ _id: hotel._id }));
});
