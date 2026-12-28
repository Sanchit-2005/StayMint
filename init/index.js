const mongoose = require("mongoose");
const Listing = require("../models/listing");
const User = require("../models/user");
const { data } = require("./data");

async function seed(username) {
  const hosts = await User.find(username ? { username } : {})
    .select("_id")
    .limit(2);
  if (hosts.length !== 1) {
    throw new Error("Choose an existing host with npm run seed -- <username>.");
  }
  const owner = hosts[0]._id;
  const result = await Listing.bulkWrite(
    data.map((listing) => ({
      updateOne: {
        filter: { title: listing.title, location: listing.location, country: listing.country },
        update: { $setOnInsert: { ...listing, owner } },
        upsert: true,
      },
    })),
  );
  return result.upsertedCount;
}

async function main() {
  require("dotenv").config({ quiet: true });
  await mongoose.connect(process.env.ATLASDB_URL || "mongodb://127.0.0.1:27017/STAYMINT");
  const added = await seed(process.argv[2]);
  console.log("New sample listings added:", added);
}

if (require.main === module) {
  main()
    .catch((error) => {
      console.error(
        error.message.startsWith("Choose an existing host")
          ? error.message
          : "Could not seed the database. Check the database connection.",
      );
      process.exitCode = 1;
    })
    .finally(() => mongoose.disconnect());
}

module.exports = seed;
