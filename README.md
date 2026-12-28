# StayMint

StayMint uses Express, EJS and MongoDB for hotel listings, guest reviews, favorites and bookings.

## Run locally

1. Install Node.js 22.20 or later in the 22, 24 or 26 release lines. Run `npm ci` in a fresh checkout.
2. Start MongoDB locally or use a development database. If you do not have a `.env` file, copy `.env.example` to `.env` and set `ATLASDB_URL` and `SECRET`. Use a private random value for `SECRET`.
3. Run `npm start` and open [StayMint](http://localhost:3000). Set `PORT` to change the listening port. In production, supply the configuration through environment variables.
4. Register an account. To add example listings to the configured database, run `npm run seed -- yourUsername` with an existing username. The script skips matching titles in the same location and country and leaves existing listings intact.

Cloudinary credentials enable JPEG and PNG uploads up to 10 MB. A new listing without a photo uses a default image. Editing without a photo keeps the existing image.

Use Razorpay test credentials for development. Checkout confirms a booking once the gateway reports a captured INR payment matching the saved order and amount. An authorized payment stays pending.

## Booking rules

- Each listing represents one bookable stay for any given night. Another guest can arrive on the departure date.
- Calendar days follow India time. A stay can last 1 to 365 nights and the minimum price is ₹1 per night.
- Checkout holds the dates for 15 minutes. Reopening the same dates during the hold reuses the order. My Bookings checks pending payments again, including when a guest closed the checkout tab.
- Expired holds are checked on demand when someone requests the dates, views their bookings or tries to remove the listing. If the payment service cannot confirm the status, the dates remain held until a later check. There is no background reconciliation worker.
- A host can remove a listing after active checkouts and upcoming or ongoing stays end. Previous bookings remain in the guest's history.

## Tests

Run `npm test`. The integration tests start a private MongoDB instance in a new temporary directory. They require a local `mongod` executable on PATH, in a standard Windows installation, or specified by `MONGOD_PATH`. Without it, the integration tests are marked skipped. The remaining tests run independently.

The tests use simulated gateway and image upload responses. They also verify a test signature using the Razorpay SDK and exercise the page scripts with simulated browser controls. They do not load your `.env` file or use your application database.
