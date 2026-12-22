function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

class CameraGateRepository {
  constructor(prisma) {
    this.prisma = prisma;
  }

  all() {
    return this.prisma.cameraGatePending.findMany();
  }

  find(guildId, userId) {
    if (!isNonEmptyString(guildId) || !isNonEmptyString(userId)) return null;
    return this.prisma.cameraGatePending.findUnique({
      where: { guildId_userId: { guildId, userId } },
    });
  }

  upsert(guildId, userId, channelId, deadlineAt) {
    return this.prisma.cameraGatePending.upsert({
      where: { guildId_userId: { guildId, userId } },
      create: { guildId, userId, channelId, deadlineAt },
      update: { channelId, deadlineAt },
    });
  }

  clear(guildId, userId) {
    if (!isNonEmptyString(guildId) || !isNonEmptyString(userId)) return null;
    return this.prisma.cameraGatePending.deleteMany({ where: { guildId, userId } });
  }
}

module.exports = { CameraGateRepository };
