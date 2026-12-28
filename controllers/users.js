const User = require("../models/user");
const { signupSchema } = require("../JoiSchema");

exports.renderSignupForm = (req, res) => res.render("users/signup");
exports.renderLoginForm = (req, res) => res.render("users/login");

exports.signup = async (req, res, next) => {
  const { error, value } = signupSchema.validate(req.body);
  if (error) {
    req.flash("fail", "Enter a username, a valid email and a password.");
    return res.redirect("/signup");
  }
  const { username, password, email } = value;
  try {
    const user = await User.register(new User({ username, email }), password);
    req.login(user, (err) => {
      if (err) return next(err);
      req.flash("success", "Welcome to StayMint");
      res.redirect(res.locals.redirectTo || "/listings");
    });
  } catch (err) {
    if (err.name !== "UserExistsError" && err.code !== 11000) throw err;
    req.flash("fail", "That username is already taken.");
    res.redirect("/signup");
  }
};

exports.validateLogin = (req, res, next) => {
  const { username, password } = req.body || {};
  if (
    typeof username !== "string" ||
    !username.trim() ||
    typeof password !== "string" ||
    !password
  ) {
    req.flash("fail", "Enter your username and password.");
    return res.redirect("/login");
  }
  req.body.username = username.trim();
  next();
};

exports.login = (req, res) => {
  req.flash("success", "Welcome back to StayMint");
  res.redirect(res.locals.redirectTo || "/listings");
};

exports.logout = (req, res, next) => {
  req.logout((err) => {
    if (err) return next(err);
    req.flash("success", "You have logged out.");
    res.redirect("/listings");
  });
};
