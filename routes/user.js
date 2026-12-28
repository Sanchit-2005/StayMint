const router = require("express").Router();
const passport = require("passport");
const users = require("../controllers/users");
const { saveRedirectTo } = require("../middleware");

router.get("/signup", users.renderSignupForm);
router.post("/signup", saveRedirectTo, users.signup);
router.get("/login", users.renderLoginForm);
router.post(
  "/login",
  saveRedirectTo,
  users.validateLogin,
  passport.authenticate("local", {
    failureRedirect: "/login",
    failureFlash: true,
  }),
  users.login,
);
router.post("/logout", users.logout);

module.exports = router;
