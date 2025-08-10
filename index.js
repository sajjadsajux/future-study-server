require("dotenv").config();
const express = require("express");
const cors = require("cors");

const app = express();
const port = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());

const Stripe = require("stripe");
const stripe = Stripe(process.env.STRIPE_SECRET_KEY);

var admin = require("firebase-admin");

const decodedKey = Buffer.from(process.env.FB_SERVICE_KEY, "base64").toString("utf8");
const serviceAccount = JSON.parse(decodedKey);
admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
});

const { MongoClient, ServerApiVersion, ObjectId } = require("mongodb");
const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@infinity-cluster.qbjm0du.mongodb.net/?retryWrites=true&w=majority&appName=infinity-cluster`;

// Create a MongoClient with a MongoClientOptions object to set the Stable API version
const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  },
});

async function run() {
  try {
    // Connect the client to the server	(optional starting in v4.7)
    // await client.connect();
    // database and collection
    const db = client.db("futureStudyDB");
    const usersCollection = db.collection("users");
    const scholarshipCollection = db.collection("scholarships");
    const reviewsCollection = db.collection("reviews");
    const applicationsCollection = db.collection("applications");

    const verifyToken = async (req, res, next) => {
      const authHeader = req.headers.authorization || "";
      if (!authHeader.startsWith("Bearer ")) {
        return res.status(401).send({ error: "Unauthorized" });
      }
      const token = authHeader.split(" ")[1];

      try {
        const decodedToken = await admin.auth().verifyIdToken(token);
        req.user = decodedToken;
        next();
      } catch (error) {
        res.status(401).send({ error: "Unauthorized" });
      }
    };
    const verifyModeratorOrAdmin = async (req, res, next) => {
      const email = req.user?.email;

      if (!email) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      const user = await usersCollection.findOne({ email });

      if (!user || (user.role !== "moderator" && user.role !== "admin")) {
        return res.status(403).json({ message: "Forbidden: Not a moderator or admin" });
      }

      next();
    };

    // users
    // 🔹 Store new user on registration
    app.post("/users", async (req, res) => {
      const user = req.body;

      if (!user.email) {
        return res.status(400).json({ error: "Email is required" });
      }

      try {
        // Check if user already exists
        const existingUser = await usersCollection.findOne({ email: user.email });
        if (existingUser) {
          return res.status(200).json({ message: "User already exists" });
        }

        // Insert new user
        const result = await usersCollection.insertOne(user);
        res.status(201).json({ message: "User created", insertedId: result.insertedId });
      } catch (error) {
        console.error("User insert error:", error);
        res.status(500).json({ error: "Internal server error" });
      }
    });

    // Update user role
    app.patch("/users/:id/role", verifyToken, verifyModeratorOrAdmin, async (req, res) => {
      const { id } = req.params;
      const { role } = req.body;
      const result = await usersCollection.updateOne({ _id: new ObjectId(id) }, { $set: { role } });
      res.send(result);
    });

    // Delete user
    app.delete("/users/:id", verifyToken, verifyModeratorOrAdmin, async (req, res) => {
      try {
        const { id } = req.params;
        const user = await usersCollection.findOne({ _id: new ObjectId(id) });
        if (!user) return res.status(404).json({ error: "User not found" });

        await admin.auth().deleteUser(user.firebaseUid);

        const result = await usersCollection.deleteOne({ _id: new ObjectId(id) });

        res.json({ message: "User deleted from Firebase and database", result });
      } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Failed to delete user" });
      }
    });

    // Get all users
    app.get("/users", verifyToken, verifyModeratorOrAdmin, async (req, res) => {
      const users = await usersCollection.find().toArray();
      res.send(users);
    });

    app.get("/users/email/:email", async (req, res) => {
      const email = req.params.email;

      try {
        const user = await usersCollection.findOne({ email });
        if (!user) return res.status(404).json({ error: "User not found" });
        res.json(user);
      } catch (error) {
        console.error("Fetch user by email error:", error);
        res.status(500).json({ error: "Server error" });
      }
    });

    //Update last login
    // 🔄 Update last_login on login
    app.patch("/users/:email", async (req, res) => {
      const email = req.params.email;
      const { last_login } = req.body;

      try {
        const result = await usersCollection.updateOne({ email }, { $set: { last_login } });

        res.send({ modified: result.modifiedCount > 0 });
      } catch (err) {
        console.error(err);
        res.status(500).send({ error: "Something went wrong" });
      }
    });

    //  get user roles

    app.get("/users/:email/role", async (req, res) => {
      const email = req.params.email;
      const user = await usersCollection.findOne({ email });
      if (user && user.role) {
        res.json({ role: user.role });
      } else {
        res.json({ role: "user" }); // default role
      }
    });

    // scholarhips              scholarhips                            scholarhips

    app.post("/scholarships", verifyToken, verifyModeratorOrAdmin, async (req, res) => {
      try {
        const scholarship = req.body;
        const result = await scholarshipCollection.insertOne(scholarship);
        res.send(result);
      } catch (error) {
        console.error("Error adding scholarship:", error);
        res.status(500).json({ message: "Internal Server Error" });
      }
    });

    // get scholarship by searchquery
    // get scholarship by searchquery
    app.get("/scholarships", async (req, res) => {
      try {
        const search = req.query.search || "";
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 10;
        const skip = (page - 1) * limit;

        const sortByDeadline = req.query.sortByDeadline || "soonest"; // new param
        let sortOrder = 1;
        if (sortByDeadline === "furthest") {
          sortOrder = -1;
        }

        const query = {
          $or: [{ scholarshipName: { $regex: search, $options: "i" } }, { universityName: { $regex: search, $options: "i" } }, { degree: { $regex: search, $options: "i" } }],
        };

        const total = await scholarshipCollection.countDocuments(query);
        const scholarships = await scholarshipCollection
          .find(query)
          .sort({ applicationDeadline: sortOrder }) // <-- added sort here
          .skip(skip)
          .limit(limit)
          .toArray();

        res.send({
          scholarships,
          currentPage: page,
          totalPages: Math.ceil(total / limit),
          totalItems: total,
        });
      } catch (err) {
        console.error("Error fetching paginated scholarships:", err);
        res.status(500).json({ error: "Failed to fetch scholarships" });
      }
    });

    // get scholarhsipt by id

    app.get("/scholarships/:id", verifyToken, async (req, res) => {
      const { id } = req.params;
      const result = await scholarshipCollection.findOne({ _id: new ObjectId(id) });
      res.send(result);
    });
    // PATCH update scholarship
    app.patch("/scholarships/:id", verifyToken, async (req, res) => {
      const { id } = req.params;
      const updatedData = req.body;
      const result = await scholarshipCollection.updateOne({ _id: new ObjectId(id) }, { $set: updatedData });
      res.send(result);
    });

    // DELETE scholarship
    app.delete("/scholarships/:id", verifyToken, async (req, res) => {
      const { id } = req.params;
      const result = await scholarshipCollection.deleteOne({ _id: new ObjectId(id) });
      res.send(result);
    });

    // top scholarhships
    // 🥇 Top Scholarships Route
    app.get("/top-scholarships", async (req, res) => {
      try {
        const topScholarships = await scholarshipCollection.find().sort({ applicationFees: 1, scholarshipPostDate: -1 }).limit(8).toArray();

        const withAvgRatings = await Promise.all(
          topScholarships.map(async (scholarship) => {
            const scholarshipId = scholarship._id.toString();
            const reviews = await reviewsCollection.find({ scholarshipId }).toArray();

            const totalReviews = reviews.length;
            const avgRating = totalReviews ? reviews.reduce((sum, r) => sum + r.rating, 0) / totalReviews : 0;

            return {
              ...scholarship,
              avgRating: parseFloat(avgRating.toFixed(2)),
              totalReviews,
            };
          })
        );

        res.send(withAvgRatings);
      } catch (error) {
        console.error("Failed to fetch top scholarships:", error);
        res.status(500).send({ error: "Failed to fetch data" });
      }
    });

    // scholarhship details
    // GET single scholarship by ID
    app.get("/scholarships-details/:id", verifyToken, async (req, res) => {
      const { id } = req.params;
      try {
        const scholarship = await scholarshipCollection.findOne({ _id: new ObjectId(id) });
        if (!scholarship) {
          return res.status(404).json({ message: "Scholarship not found" });
        }
        res.json(scholarship);
      } catch (error) {
        console.error("Error fetching scholarship:", error);
        res.status(500).json({ message: "Internal Server Error" });
      }
    });

    // reviews

    // Submit a new review
    app.post("/reviews", verifyToken, async (req, res) => {
      const review = req.body;
      try {
        await reviewsCollection.insertOne(review);

        // Recalculate average rating
        const all = await reviewsCollection.find({ scholarshipId: review.scholarshipId }).toArray();
        const avg = all.reduce((sum, r) => sum + r.rating, 0) / all.length;

        await scholarshipCollection.updateOne(
          { _id: new ObjectId(review.scholarshipId) },
          {
            $set: {
              avgRating: parseFloat(avg.toFixed(2)),
              totalReviews: all.length,
            },
          }
        );

        res.status(200).json({ message: "Review added" });
      } catch (err) {
        res.status(500).json({ error: "Failed to submit review" });
      }
    });
    // all reviews

    app.get("/reviews", verifyToken, verifyModeratorOrAdmin, async (req, res) => {
      try {
        const result = await reviewsCollection.find().toArray();
        res.send(result);
      } catch (err) {
        res.status(500).json({ error: "Failed to fetch reviews" });
      }
    });

    // Fetch all reviews without filter to test
    app.get("/success-reviews", async (req, res) => {
      try {
        const result = await reviewsCollection.find().limit(10).toArray();
        console.log("All reviews:", result);
        res.send(result);
      } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Failed to fetch reviews" });
      }
    });

    // Get all reviews for a scholarship
    app.get("/reviews/:id", verifyToken, async (req, res) => {
      const id = req.params.id;
      const result = await reviewsCollection.find({ scholarshipId: id }).toArray();
      res.send(result);
    });
    // Get all reviews by a user
    app.get("/my-reviews", verifyToken, async (req, res) => {
      const email = req.query.email;
      try {
        const reviews = await reviewsCollection.find({ userEmail: email }).toArray();
        res.send(reviews);
      } catch {
        res.status(500).json({ error: "Failed to fetch user reviews" });
      }
    });

    // Update review
    app.patch("/reviews/:id", verifyToken, async (req, res) => {
      const { id } = req.params;
      const update = req.body;
      try {
        const result = await reviewsCollection.updateOne({ _id: new ObjectId(id) }, { $set: update });
        res.send(result);
      } catch {
        res.status(500).json({ error: "Failed to update review" });
      }
    });

    // Delete review
    app.delete("/reviews/:id", verifyToken, async (req, res) => {
      const { id } = req.params;
      try {
        const result = await reviewsCollection.deleteOne({ _id: new ObjectId(id) });
        res.send(result);
      } catch {
        res.status(500).json({ error: "Failed to delete review" });
      }
    });

    // application     // application     // application     // application

    // // Save scholarship application
    app.post("/apply-scholarship", verifyToken, async (req, res) => {
      const applicationData = req.body;

      try {
        // You can validate fields here if needed

        const result = await applicationsCollection.insertOne(applicationData);
        res.status(201).json({ message: "Application submitted successfully", insertedId: result.insertedId });
      } catch (error) {
        res.status(500).json({ error: "Failed to save application" });
      }
    });

    // // get my application

    app.get("/applications/my", verifyToken, async (req, res) => {
      const email = req.query.email;
      if (!email || req.user.email !== email) {
        return res.status(403).json({ message: "Forbidden" });
      }

      try {
        const applications = await applicationsCollection.find({ userEmail: email }).toArray();
        res.json(applications);
      } catch (err) {
        console.error("Error fetching applications:", err);
        res.status(500).json({ message: "Internal Server Error" });
      }
    });

    // Add GET Route for one application
    app.get("/applications/:id", verifyToken, async (req, res) => {
      const { id } = req.params;
      const result = await applicationsCollection.findOne({ _id: new ObjectId(id) });
      res.send(result);
    });
    // Add PATCH route for editing

    app.patch("/applications/:id", verifyToken, async (req, res) => {
      const { id } = req.params;
      const updatedData = req.body;

      const result = await applicationsCollection.updateOne({ _id: new ObjectId(id) }, { $set: updatedData });
      res.send(result);
    });

    // // cancel my application

    app.patch("/applications/:id/cancel", verifyToken, async (req, res) => {
      const id = req.params.id;

      try {
        const result = await applicationsCollection.updateOne({ _id: new ObjectId(id) }, { $set: { applicationStatus: "cancelled" } });
        res.json(result);
      } catch (err) {
        console.error("Error cancelling application:", err);
        res.status(500).json({ message: "Internal Server Error" });
      }
    });

    // for admin and moderator applications
    // app.get("/applications", verifyToken, verifyModeratorOrAdmin, async (req, res) => {
    //   try {
    //     const applications = await applicationsCollection.find().toArray();
    //     res.send(applications);
    //   } catch (err) {
    //     console.error("Failed to fetch applications:", err);
    //     res.status(500).json({ message: "Internal server error" });
    //   }
    // });

    // For admin and moderator: fetch applications with optional sorting

    app.get("/applications", verifyToken, verifyModeratorOrAdmin, async (req, res) => {
      try {
        const sortBy = req.query.sortBy; // expected: 'appliedDate' or 'applicationDeadline'
        const sortOrder = req.query.order === "desc" ? -1 : 1;

        const sortOptions = {};
        if (sortBy === "applicationDate") {
          sortOptions.applicationDate = sortOrder;
        } else if (sortBy === "scholarshipDeadline") {
          sortOptions.scholarshipDeadline = sortOrder;
        }

        const applications = await applicationsCollection.find().sort(sortOptions).toArray();
        res.send(applications);
      } catch (err) {
        console.error("Failed to fetch applications:", err);
        res.status(500).json({ message: "Internal server error" });
      }
    });

    app.patch("/applications/feedback/:id", verifyToken, verifyModeratorOrAdmin, async (req, res) => {
      const id = req.params.id;
      const { feedback } = req.body;

      if (!feedback) {
        return res.status(400).json({ message: "Feedback is required" });
      }

      try {
        const result = await applicationsCollection.updateOne({ _id: new ObjectId(id) }, { $set: { feedback } });
        res.send(result);
      } catch (err) {
        console.error("Feedback error:", err);
        res.status(500).json({ message: "Failed to add feedback" });
      }
    });

    app.patch("/applications/status/:id", verifyToken, verifyModeratorOrAdmin, async (req, res) => {
      const id = req.params.id;
      const { applicationStatus } = req.body;

      if (!["rejected", "pending", "processing", "completed"].includes(applicationStatus)) {
        return res.status(400).json({ message: "Invalid status value" });
      }

      try {
        const result = await applicationsCollection.updateOne({ _id: new ObjectId(id) }, { $set: { applicationStatus } });
        res.send(result);
      } catch (err) {
        console.error("Status update error:", err);
        res.status(500).json({ message: "Failed to update status" });
      }
    });

    // GET /admin/applications-summary
    app.get("/applications-summary", verifyToken, verifyModeratorOrAdmin, async (req, res) => {
      try {
        const summary = await applicationsCollection
          .aggregate([
            {
              $group: {
                _id: "$applicationStatus",
                count: { $sum: 1 },
              },
            },
          ])
          .toArray();

        // Transform to frontend-friendly format
        const formatted = summary.map((item) => ({
          name: item._id,
          value: item.count,
        }));

        res.send(formatted);
      } catch (err) {
        console.error("Failed to get summary:", err);
        res.status(500).send({ error: "Internal server error" });
      }
    });

    // payment

    // Create payment intent
    app.post("/create-payment-intent", async (req, res) => {
      const { amount } = req.body;

      try {
        const paymentIntent = await stripe.paymentIntents.create({
          amount: amount * 100, // Stripe expects amount in cents
          currency: "usd",
          payment_method_types: ["card"],
        });

        res.send({
          clientSecret: paymentIntent.client_secret,
        });
      } catch (error) {
        console.error("Payment Intent Error:", error);
        res.status(500).send({ error: "Payment failed" });
      }
    });

    // Send a ping to confirm a successful connection
    // await client.db("admin").command({ ping: 1 });
    console.log("Pinged your deployment. You successfully connected to MongoDB!");
  } finally {
    // Ensures that the client will close when you finish/error
    // await client.close();
  }
}
run().catch(console.dir);

app.get("/", (req, res) => {
  res.send("Hello World!");
});

app.listen(port, () => {
  console.log(`Example app listening on port ${port}`);
});
