const FeedData = require("../models/FeedData");
const Downlink = require("../models/Downlink");
const SensorData = require("../models/SensorData");

// Feed data, downlinks and saved uplinks point to a device by its DevEUI (see docs/API.md, "IDs").
// When a device is edited, they must follow it: otherwise changing the DevEUI would leave the device without its
// Frame Ports (the Queue could no longer send) and its Task / history rows would belong to a device that does not exist.
//   oldEui / newEui  DevEUI before / after the edit (stored lower case)
//   deviceName       name after the edit (feed data and downlinks keep a copy for display)
// Returns how many rows were moved.
async function followDeviceEdit({ oldEui, newEui, deviceName }) {
  const moved = { feedData: 0, downlinks: 0, sensorData: 0 };
  if (!oldEui || !newEui) return moved;
  const changedEui = String(oldEui).toLowerCase() !== String(newEui).toLowerCase();

  // (FeedData.moveDevice first removes rows left behind for the new DevEUI by a device that no longer exists: they would clash
  // with the moved ones, unique DevEUI + port)
  moved.feedData = await FeedData.moveDevice(oldEui, newEui, deviceName);
  if (!changedEui) return moved;   // same DevEUI: only the name copy needed refreshing, nothing else points elsewhere

  moved.downlinks = await Downlink.moveDevice(oldEui, newEui, deviceName);
  moved.sensorData = await SensorData.moveDevice(oldEui, newEui);
  return moved;
}

module.exports = { followDeviceEdit };
