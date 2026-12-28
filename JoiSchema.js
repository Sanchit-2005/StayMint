const Joi = require("joi");
const Listing = require("./models/listing");

const text = Joi.string().trim().required();

module.exports.schema = Joi.object({
  listing: Joi.object({
    title: text,
    description: text,
    price: Joi.number().min(1).multiple(0.01).required(),
    location: text,
    country: text,
    category: text.valid(...Listing.schema.path("category").enumValues),
  }).required(),
}).required();

module.exports.reviewJoiSchema = Joi.object({
  review: Joi.object({
    rating: Joi.number().integer().min(1).max(5).required(),
    comment: text,
  }).required(),
}).required();

module.exports.signupSchema = Joi.object({
  username: text,
  email: text.email({ tlds: { allow: false } }),
  password: Joi.string().pattern(/\S/).required(),
}).required();
