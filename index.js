const express = require("express");
const mysql = require("mysql2");
const cors = require("cors");

const app = express();
app.use(cors());
app.use(express.json());

const db = mysql.createConnection({
  host: "localhost",
  user: "root",
  password: "Raghad131097",
  database: "PetAdoptionDB"
});

db.connect((err) => {
  if (err) {
    console.error("Error connecting to the database:", err);
    return;
  }
  console.log("Connected to MySQL Database");
});

app.post("/admin/login", (req, res) => {
  const { username, password } = req.body;
  db.query(
    "SELECT * FROM admins WHERE username = ? AND password = ?",
    [username, password],
    (err, results) => {
      if (err) return res.status(500).json({ error: "Database error" });
      if (results.length > 0) {
        res.json({ success: true, message: "Login successful", user: results[0].username });
      } else {
        res.status(401).json({ success: false, message: "Invalid credentials" });
      }
    }
  );
});

app.get("/animals", (req, res) => {
  const { shelter_id } = req.query; 
  
  let query = `
    SELECT a.*, s.name AS shelter_name, s.location AS shelter_location
    FROM Animals a
    LEFT JOIN Shelters s ON a.shelter_id = s.shelter_id
  `;
  
  const params = [];

  if (shelter_id && shelter_id !== "undefined") {
    query += " WHERE a.shelter_id = ?";
    params.push(shelter_id);
  }

  db.query(query, params, (err, results) => {
    if (err) {
      console.error("Database Error:", err);
      return res.status(500).json({ error: err.message });
    }
    res.json(results);
  });
});

app.post("/animals", (req, res) => {
  const { name, species, breed, age, health_status, shelter_id, image_url } = req.body;
  db.query(
    "INSERT INTO Animals (name, species, breed, age, health_status, shelter_id, image_url) VALUES (?,?,?,?,?,?,?)",
    [name, species, breed, age, health_status, shelter_id, image_url],
    (err, results) => {
      if (err) return res.status(500).send(err);
      res.json({ message: "Animal added", id: results.insertId });
    }
  );
});

app.put("/animals/:id", (req, res) => {
  const { id } = req.params;
  const { name, species, breed, age, health_status, is_available, shelter_id } = req.body;
  db.query(
    "UPDATE Animals SET name=?, species=?, breed=?, age=?, health_status=?, is_available=?, shelter_id=? WHERE animal_id=?",
    [name, species, breed, age, health_status, is_available, shelter_id, id],
    (err) => {
      if (err) return res.status(500).send(err);
      res.json({ message: "Animal updated" });
    }
  );
});

app.delete("/animals/:id", (req, res) => {
  const { id } = req.params;
  db.query("DELETE FROM Animals WHERE animal_id=?", [id], (err) => {
    if (err) return res.status(500).send(err);
    res.json({ message: "Animal deleted" });
  });
});

app.post("/adoptions", (req, res) => {
  const { name, email, phone, address, animal_id } = req.body;

  db.query("SELECT is_available FROM Animals WHERE animal_id = ?", [animal_id], (err, results) => {
    if (err) return res.status(500).send(err);
    if (results.length === 0) return res.status(404).json({ message: "Animal not found" });
    if (results[0].is_available === 0) {
      return res.status(400).json({ message: "This pet has already been adopted." });
    }

    db.query(
      "INSERT INTO Adopters (name, email, phone, address) VALUES (?,?,?,?)",
      [name, email, phone, address],
      (err1, result) => {
        if (err1) return res.status(500).send(err1);
        const adopter_id = result.insertId;

        db.query(
          "INSERT INTO AdoptionApplications (adopter_id, animal_id, application_date) VALUES (?,?,CURDATE())",
          [adopter_id, animal_id],
          (err2) => {
            if (err2) return res.status(500).send(err2);
            res.json({ message: "Application submitted successfully" });
          }
        );
      }
    );
  });
});

app.get("/adoptions", (req, res) => {
  const query = `
    SELECT 
      ap.application_id, 
      a.name AS animal, 
      a.animal_id, 
      ad.name AS adopter, 
      ap.application_date, 
      ap.status,
      s.name AS shelter_name,
      s.location AS shelter_location
    FROM AdoptionApplications ap
    JOIN Animals a ON ap.animal_id = a.animal_id
    JOIN Adopters ad ON ap.adopter_id = ad.adopter_id
    LEFT JOIN Shelters s ON a.shelter_id = s.shelter_id
    ORDER BY ap.application_date DESC
  `;
  db.query(query, (err, results) => {
    if (err) return res.status(500).send(err);
    res.json(results);
  });
});

app.put("/adoptions/:id", (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  db.query(
    "UPDATE AdoptionApplications SET status = ? WHERE application_id = ?",
    [status, id],
    (err) => {
      if (err) return res.status(500).send(err);

      if (status === "Approved") {
        const findAnimalSql = "SELECT animal_id FROM AdoptionApplications WHERE application_id = ?";
        
        db.query(findAnimalSql, [id], (err2, results) => {
          if (err2 || results.length === 0) return;
          const animalId = results[0].animal_id;

          db.query("UPDATE Animals SET is_available = 0 WHERE animal_id = ?", [animalId]);

          const rejectOthersSql = `
            UPDATE AdoptionApplications 
            SET status = 'Rejected' 
            WHERE animal_id = ? AND application_id != ? AND status = 'Pending'
          `;
          db.query(rejectOthersSql, [animalId, id]);
        });
      }
      res.json({ message: `Status updated to ${status}.` });
    }
  );
});
app.get("/shelters", (req, res) => {
  db.query("SELECT * FROM Shelters", (err, results) => {
    if (err) return res.status(500).send(err);
    res.json(results);
  });
});
// =====================
// ADOPTION RATE REPORT
// =====================
app.get("/reports/adoption-rate", (req, res) => {
  const query = `
    SELECT 
      s.name AS shelter_name,
      COUNT(a.animal_id) AS total_animals,
      SUM(CASE WHEN a.is_available = 0 THEN 1 ELSE 0 END) AS adopted_animals,
      ROUND(
        (SUM(CASE WHEN a.is_available = 0 THEN 1 ELSE 0 END) / COUNT(a.animal_id)) * 100,
        2
      ) AS adoption_rate
    FROM Animals a
    JOIN Shelters s ON a.shelter_id = s.shelter_id
    GROUP BY s.shelter_id
  `;

  db.query(query, (err, results) => {
    if (err) return res.status(500).send(err);
    res.json(results);
  });
});

app.listen(5000, () => {
  console.log("Server running on port 5000");
});