const express = require("express");
const cors = require("cors");
require("dotenv").config();

const app = express();
const port = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());

const { MongoClient, ServerApiVersion } = require("mongodb");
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
    await client.connect();
    // database and collection
    const db = client.db("futureStudyDB");
    const usersCollection = db.collection("users");
    const scholarshipCollection = db.collection("scholarships");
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
    // scholarhips              scholarhips                            scholarhips
    // get scholarship by searchquery
    app.get("/scholarships", async (req, res) => {
      const search = req.query.search || "";
      const query = {
        $or: [{ scholarshipName: { $regex: search, $options: "i" } }, { universityName: { $regex: search, $options: "i" } }, { degree: { $regex: search, $options: "i" } }],
      };
      const result = await scholarshipCollection.find(query).toArray();
      res.send(result);
    });

    // Send a ping to confirm a successful connection
    await client.db("admin").command({ ping: 1 });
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
