const router = require("express").Router({ mergeParams: true });
const reviews = require("../controllers/reviews");
const { isLoggin, checkReviewAuthor, validateReview, validId } = require("../middleware");

router.use((req, res, next) => validId(req, res, next, req.params.listing_id));
router.param("review_id", validId);
router.post("/", isLoggin, validateReview, reviews.createNewReview);
router.delete("/:review_id", isLoggin, checkReviewAuthor, reviews.destroyReview);

module.exports = router;
