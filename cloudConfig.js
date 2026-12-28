const cloudinary = require("cloudinary").v2;
const multer = require("multer");
const ExpressError = require("./utils/expressError");

cloudinary.config({
  cloud_name: process.env.CLOUD_NAME,
  api_key: process.env.CLOUD_API_KEY,
  api_secret: process.env.CLOUD_API_SECRET,
});

const folder = "STAYMINT_FOLDER";

// Validate the form before sending any files to Cloudinary.
exports.uploadImage = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter(req, file, done) {
    if (!["image/jpeg", "image/png"].includes(file.mimetype)) {
      return done(new ExpressError(400, "Choose a JPEG or PNG image."));
    }
    done(null, true);
  },
}).single("listing[image]");

exports.saveImage = async (file) => {
  if (!file) return undefined;
  const config = cloudinary.config();
  if (!config.cloud_name || !config.api_key || !config.api_secret) {
    throw new ExpressError(503, "Image uploads are unavailable. Try again without an image.");
  }
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder,
        disable_promises: true,
        resource_type: "image",
        allowed_formats: ["jpg", "jpeg", "png"],
      },
      (error, result) => {
        if (error || !result?.public_id || !result?.secure_url) {
          reject(
            new ExpressError(
              error?.http_code === 400 ? 400 : 502,
              "Could not upload the image. Choose a valid JPEG or PNG and try again.",
            ),
          );
        } else {
          resolve({ filename: result.public_id, url: result.secure_url });
        }
      },
    );
    stream.on("error", reject);
    stream.end(file.buffer);
  });
};

exports.removeImage = async (filename) => {
  // Sample listings use external photos shared across multiple listings.
  if (!filename?.startsWith(folder + "/")) return;
  try {
    await cloudinary.uploader.destroy(filename);
  } catch {
    console.error("Could not remove an unused listing image.");
  }
};
