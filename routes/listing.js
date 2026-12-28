const router = require("express").Router();
const listings = require("../controllers/listings");
const { isLoggin, checkOwner, validateListing, jsonRoute, validId } = require("../middleware");
const { uploadImage } = require("../cloudConfig");

router.param("id", validId);

router.get("/", listings.index);
router.post("/", isLoggin, uploadImage, validateListing, listings.addNewListing);
router.get("/new", isLoggin, listings.renderNewForm);
router.get("/search", listings.search);
router.get("/book/:id", isLoggin, listings.renderBookingPage);
router.post("/favorite/:id", jsonRoute, isLoggin, listings.favoriteListing);
router.get("/showMyFavorite", isLoggin, listings.showMyFavoriteListings);

router.get("/edit/:id", isLoggin, checkOwner, listings.renderEditForm);
router
  .route("/:id")
  .patch(isLoggin, checkOwner, uploadImage, validateListing, listings.updateListing)
  .delete(isLoggin, checkOwner, listings.destroyListing)
  .get(listings.showListing);

module.exports = router;
