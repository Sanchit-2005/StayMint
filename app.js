if (require.main === module && process.env.NODE_ENV !== "production") {
  require("dotenv").config({ quiet: true });
}

const express = require("express");
const mongoose = require("mongoose");
const methodOverride = require("method-override");
const ejsMate = require("ejs-mate");
const path = require("node:path");
const session = require("express-session");
const MongoStore = require("connect-mongo").default;
const passport = require("passport");
const LocalStrategy = require("passport-local").Strategy;
const multer = require("multer");
const User = require("./models/user");
const Booking = require("./models/booking");
const ExpressError = require("./utils/expressError");
const listingsRouter = require("./routes/listing");
const reviewsRouter = require("./routes/review");
const userRouter = require("./routes/user");
const { createGateway } = require("./paymentGateway");

passport.use(new LocalStrategy(User.authenticate()));
passport.serializeUser(User.serializeUser());
passport.deserializeUser(User.deserializeUser());

function createApp({ secret, store, gateway = createGateway() }) {
  const app = express();
  app.set("gateway", gateway);
  app.set("view engine", "ejs");
  app.set("views", path.join(__dirname, "views"));
  app.engine("ejs", ejsMate);
  app.use(express.static(path.join(__dirname, "public")));
  app.use(methodOverride("_method"));
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  app.use(
    session({
      store,
      secret,
      resave: false,
      saveUninitialized: false,
      cookie: { httpOnly: true, sameSite: "lax", maxAge: 7 * 24 * 60 * 60 * 1000 },
    }),
  );

  app.use(passport.initialize());
  app.use(passport.session());
  app.use((req, res, next) => {
    // Reading an empty flash queue should not create a session for every visitor.
    const messages = req.session.flash || {};
    delete req.session.flash;
    res.locals.success = messages.success || [];
    res.locals.fail = messages.fail || [];
    res.locals.error = messages.error || [];
    res.locals.currUser = req.user;
    req.flash = (type, message) => {
      const queue = (req.session.flash ??= {});
      (queue[type] ??= []).push(message);
    };
    next();
  });

  app.get("/", (req, res) => res.redirect("/listings"));
  app.use("/listings", require("./routes/payments"));
  app.use("/listings", listingsRouter);
  app.use("/listings/:listing_id/reviews", reviewsRouter);
  app.use("/", userRouter);
  app.use((req, res, next) => next(new ExpressError(404, "Page not found.")));

  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    let status = 500;
    let message = "Something went wrong. Please try again.";
    if (err instanceof ExpressError) {
      status = err.statusCode;
      message = err.message;
    } else if (err instanceof multer.MulterError) {
      status = 400;
      message = err.message;
    } else if (err.status >= 400 && err.status < 500) {
      status = err.status;
      message = "Invalid request.";
    } else {
      console.error("Request failed", req.method, err.name || "Error");
    }

    res.status(status);
    if (
      res.locals.jsonRoute ||
      req.is("application/json") ||
      req.accepts(["html", "json"]) === "json"
    ) {
      return res.json({ success: false, message });
    }
    // Body parsing and session errors can occur before flash messages are loaded.
    res.render("listings/error", {
      success: [],
      fail: [],
      error: [],
      currUser: req.user,
      message,
    });
  });
  return app;
}

async function start({ env = process.env, gateway = createGateway(env), host } = {}) {
  const { ATLASDB_URL, SECRET, PORT = 3000 } = env;
  if (!ATLASDB_URL || !SECRET) {
    throw new Error("Set ATLASDB_URL and SECRET before starting StayMint.");
  }
  await mongoose.connect(ATLASDB_URL);
  const store = MongoStore.create({
    client: mongoose.connection.getClient(),
    crypto: { secret: SECRET },
    touchAfter: 24 * 60 * 60,
  });
  await Promise.all([store.collectionP, Booking.init(), User.init()]);
  const app = createApp({ secret: SECRET, store, gateway });
  return new Promise((resolve, reject) => {
    const server = app.listen({ port: Number(PORT), host }, (error) => {
      if (error) return reject(error);
      console.log("StayMint is listening on port", server.address().port);
      resolve(server);
    });
  });
}

if (require.main === module) {
  start().catch(async (error) => {
    console.error(
      "StayMint could not start.",
      !process.env.ATLASDB_URL || !process.env.SECRET ? error.message : error.code || error.name,
    );
    await mongoose.disconnect();
    process.exitCode = 1;
  });
}

module.exports = { createApp, start };
