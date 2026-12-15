const SensorData = require("../models/SensorData");

// Latest uplink per device (used to fill the tabular view on page load)
const getLatest = async (req, res) => {
  try {
    // One query: the newest uplink of every device that is not a "partial" dataset (a saved partial is a summary of
    // earlier chunks, with no RSSI / SNR of its own). It reads the index dev_eui + timestamp, not every saved uplink.
    res.json(await SensorData.latestPerDevice());
  } catch (err) {
    console.error("❌ Error fetching latest data:", err.message);
    res.status(500).json({ error: "Failed to fetch latest data" });
  }
};

module.exports = { getLatest };
