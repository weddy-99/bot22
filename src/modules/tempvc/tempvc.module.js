const { CameraGateService } = require("./services/camera-gate.service");
const { TempVoiceService } = require("./services/temp-voice.service");

module.exports = {
  name: "tempvc",
  async onStart(app) {
    const service = new TempVoiceService(app);
    app.services.tempVoice = service;
    await service.start();

    const cameraGate = new CameraGateService(app);
    app.services.cameraGate = cameraGate;
    await cameraGate.start();
  },
  onStop(app) {
    app.services.cameraGate?.stop();
    app.services.tempVoice?.stop();
  },
};
