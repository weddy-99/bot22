module.exports = {
  event: "clientReady",
  once: true,
  async execute(app) {
    await app.services.tempVoice.recover();
    await app.services.cameraGate?.recover();
  },
};
