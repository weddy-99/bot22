module.exports = {
  event: "voiceStateUpdate",
  async execute(app, oldState, newState) {
    await app.services.cameraGate?.handleVoiceStateUpdate(oldState, newState);
  },
};
