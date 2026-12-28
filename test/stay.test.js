const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHmac } = require("node:crypto");
const { getStay, today, amountInPaise } = require("../utils/stay");
const { createGateway } = require("../paymentGateway");
const { start } = require("../app");
const { schema } = require("../JoiSchema");

test("startup fails before listening if the database URL or secret is missing", async () => {
  await assert.rejects(start({ env: {} }), /ATLASDB_URL and SECRET/);
});

test("calendar boundaries use India time and impossible dates are rejected", () => {
  assert.equal(today(new Date("2030-03-01T18:29:59Z")), "2030-03-01");
  assert.equal(today(new Date("2030-03-01T18:30:00Z")), "2030-03-02");
  for (const invalid of [
    undefined,
    null,
    4,
    {},
    "2099-02-29",
    "2099-04-31",
    "2099-01-01T00:00:00Z",
  ]) {
    assert.throws(() => getStay({ checkInDate: invalid, checkOutDate: "2099-05-01" }), {
      statusCode: 400,
    });
  }
  const { nights } = getStay({ checkInDate: "2096-02-28", checkOutDate: "2096-03-01" });
  assert.equal(nights.length, 2);
});

test("prices preserve paise, reject invalid precision and do not accept form-supplied image URLs", () => {
  assert.equal(amountInPaise(18.15, 3), 5445);
  assert.throws(() => amountInPaise(Number.MAX_SAFE_INTEGER, 3), { statusCode: 400 });
  const listing = {
    title: " Lake ",
    description: "Suite",
    price: "12.01",
    location: "Pune",
    country: "India",
    category: "Beach",
  };
  assert.equal(schema.validate({ listing }).value.listing.title, "Lake");
  assert.ok(schema.validate({ listing: { ...listing, price: "12.001" } }).error);
  assert.ok(schema.validate({ listing: { ...listing, image: { url: "example" } } }).error);
});

test("the installed Razorpay SDK verifies the stored order and payment with test credentials", () => {
  const secret = "test-secret";
  const gateway = createGateway({ GATEWAY_API_KEY: "test-key", GATEWAY_API_SECRET: secret });
  const signature = createHmac("sha256", secret).update("order_1|pay_2").digest("hex");
  assert.equal(gateway.verify("order_1", "pay_2", signature), true);
  assert.equal(gateway.verify("order_3", "pay_2", signature), false);
  assert.equal(createGateway({}), null);
});

test("Cloudinary accepts a validated image and returns a useful error if the upload fails", async (t) => {
  const { Writable } = require("node:stream");
  const cloud = require("cloudinary").v2;
  const images = require("../cloudConfig");
  t.mock.method(cloud, "config", () => ({
    cloud_name: "test",
    api_key: "test",
    api_secret: "test",
  }));
  let failure = null;
  const upload = t.mock.method(cloud.uploader, "upload_stream", (options, callback) => {
    assert.deepEqual(options.allowed_formats, ["jpg", "jpeg", "png"]);
    return new Writable({
      write(bytes, encoding, done) {
        assert.equal(bytes.toString(), "image-bytes");
        callback(failure, {
          public_id: "STAYMINT_FOLDER/pic",
          secure_url: "https://example.com/pic",
        });
        done();
      },
    });
  });
  const file = { buffer: Buffer.from("image-bytes") };
  assert.equal(await images.saveImage(), undefined);
  assert.equal(upload.mock.callCount(), 0);
  assert.deepEqual(await images.saveImage(file), {
    filename: "STAYMINT_FOLDER/pic",
    url: "https://example.com/pic",
  });
  failure = { http_code: 400 };
  await assert.rejects(images.saveImage(file), { statusCode: 400 });
  failure = { http_code: 500 };
  await assert.rejects(images.saveImage(file), { statusCode: 502 });
  const destroy = t.mock.method(cloud.uploader, "destroy", async () => ({}));
  await images.removeImage("listingimage");
  assert.equal(destroy.mock.callCount(), 0);
  await images.removeImage("STAYMINT_FOLDER/pic");
  assert.equal(destroy.mock.callCount(), 1);
});
