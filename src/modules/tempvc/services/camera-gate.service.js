const { CameraGateRepository } = require("../../../database/repositories/camera-gate.repository");
const en = require("../locales/en.json");
const ar = require("../locales/ar.json");
const { ACTIONS, deadlineFrom, decide, remainingMs } = require("../utils/camera-gate-machine");

const DISCONNECT_REASON = "Camera is off in the camera room";

class CameraGateService {
  constructor(app) {
    this.app = app;
    this.repository = new CameraGateRepository(app.prisma);
    this.pending = new Map();
    this.timers = new Map();
  }

  async start() {
    this.pending.clear();
    this.timers.clear();
  }

  stop() {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
  }

  async cameraConfig(guildId) {
    const config = await this.app.services.tempVoice.config(guildId);
    if (!config?.cameraChannelId) return null;
    return config;
  }

  async handleVoiceStateUpdate(oldState, newState) {
    const member = newState?.member ?? oldState?.member;
    const guild = newState?.guild ?? oldState?.guild ?? member?.guild;
    if (!member || member.user?.bot || !guild) return ACTIONS.NONE;

    const config = await this.cameraConfig(guild.id);
    if (!config) return ACTIONS.NONE;

    const roomId = config.cameraChannelId;
    const oldChannelId = oldState?.channelId ?? null;
    const newChannelId = newState?.channelId ?? null;
    const inRoom = newChannelId === roomId;
    if (!inRoom && oldChannelId !== roomId) return ACTIONS.NONE;

    return this.evaluate(guild, member.id, {
      inRoom,
      cameraOn: inRoom ? Boolean(newState?.selfVideo) : false,
      channelId: roomId,
      graceSeconds: config.cameraGraceSeconds,
    });
  }

  async evaluate(guild, userId, options) {
    const key = this.key(guild.id, userId);
    const pending = this.pending.get(key) ?? null;
    const action = decide({
      pending,
      inRoom: options.inRoom,
      cameraOn: options.cameraOn,
      now: Date.now(),
    });
    if (action === ACTIONS.NONE) return action;
    if (action === ACTIONS.CANCEL) {
      await this.cancel(guild.id, userId);
      return action;
    }
    if (action === ACTIONS.START) {
      await this.begin(guild, userId, options.channelId, options.graceSeconds);
      return action;
    }
    await this.kick(guild, userId, options.channelId);
    return action;
  }

  async begin(guild, userId, channelId, graceSeconds) {
    const key = this.key(guild.id, userId);
    const row = await this.repository.upsert(
      guild.id,
      userId,
      channelId,
      deadlineFrom(Date.now(), graceSeconds),
    );
    this.pending.set(key, row);
    this.arm(guild.id, userId, row);
    await this.notify(guild, userId, channelId, "camera.dm_warn", "camera.mention");
    this.app.logger.info({ guildId: guild.id, userId, channelId }, "camera gate window started");
  }

  arm(guildId, userId, row) {
    const key = this.key(guildId, userId);
    const existing = this.timers.get(key);
    if (existing) clearTimeout(existing);
    const timer = setTimeout(
      () => {
        this.timers.delete(key);
        this.onDeadline(guildId, userId).catch((error) =>
          this.app.logger.warn({ error, guildId, userId }, "camera gate deadline failed"),
        );
      },
      remainingMs(row.deadlineAt, Date.now()),
    );
    timer.unref?.();
    this.timers.set(key, timer);
  }

  async onDeadline(guildId, userId) {
    const guild = this.app.client.guilds.cache.get(guildId);
    const row = this.pending.get(this.key(guildId, userId));
    if (!guild || !row) return ACTIONS.NONE;
    const state = guild.voiceStates?.cache?.get(userId);
    const action = decide({
      pending: row,
      inRoom: state?.channelId === row.channelId,
      cameraOn: Boolean(state?.selfVideo),
      now: Date.now(),
    });
    if (action === ACTIONS.CANCEL) {
      await this.cancel(guildId, userId);
      return action;
    }
    if (action === ACTIONS.KICK) {
      await this.kick(guild, userId, row.channelId);
      return action;
    }
    this.arm(guildId, userId, row);
    return action;
  }

  async kick(guild, userId, channelId) {
    const member = await this.resolveMember(guild, userId);
    if (member?.voice?.channelId === channelId) {
      await member.voice.disconnect(DISCONNECT_REASON).catch((error) => {
        this.app.logger.warn({ error, guildId: guild.id, userId }, "camera gate disconnect failed");
      });
    }
    await this.notify(guild, userId, channelId, "camera.dm_kick", "camera.mention_kick");
    await this.cancel(guild.id, userId);
    this.app.logger.info({ guildId: guild.id, userId, channelId }, "camera gate removed member");
  }

  async cancel(guildId, userId) {
    const key = this.key(guildId, userId);
    const timer = this.timers.get(key);
    if (timer) clearTimeout(timer);
    this.timers.delete(key);
    this.pending.delete(key);
    await this.repository
      .clear(guildId, userId)
      .catch((error) =>
        this.app.logger.warn({ error, guildId, userId }, "camera gate row clear failed"),
      );
  }

  async dm(guild, userId, key) {
    const member = await this.resolveMember(guild, userId);
    if (!member?.user?.send) {
      this.app.logger.warn({ guildId: guild.id, userId }, "camera gate DM skipped: member missing");
      return false;
    }
    const locale = await this.guildLocale(guild.id);
    const content = cameraText(locale, key);
    try {
      await member.user.send({ content });
      return true;
    } catch (error) {
      this.app.logger.warn({ error, guildId: guild.id, userId }, "camera gate DM failed");
      return false;
    }
  }

  async notify(guild, userId, channelId, dmKey, mentionKey) {
    const delivered = await this.dm(guild, userId, dmKey);
    if (delivered) return true;
    return this.mentionInRoom(guild, userId, channelId, mentionKey);
  }

  async mentionInRoom(guild, userId, channelId, key) {
    const channel = await this.resolveChannel(guild, channelId);
    if (!channel?.send) {
      this.app.logger.warn(
        { guildId: guild.id, userId, channelId },
        "camera gate mention skipped: channel not sendable",
      );
      return false;
    }
    const locale = await this.guildLocale(guild.id);
    try {
      await channel.send({ content: cameraText(locale, key, { user: `<@${userId}>` }) });
      return true;
    } catch (error) {
      this.app.logger.warn({ error, guildId: guild.id, userId }, "camera gate mention failed");
      return false;
    }
  }

  async guildLocale(guildId) {
    try {
      return await this.app.services.tempVoice.guildLocale(guildId);
    } catch {
      return this.app.config?.defaultLocale ?? "en-US";
    }
  }

  async resolveChannel(guild, channelId) {
    const cached = guild.channels?.cache?.get?.(channelId);
    if (cached) return cached;
    if (!guild.channels?.fetch) return null;
    return guild.channels.fetch(channelId).catch(() => null);
  }

  async resolveMember(guild, userId) {
    const cached = guild.members?.cache?.get?.(userId);
    if (cached) return cached;
    if (!guild.members?.fetch) return null;
    return guild.members.fetch(userId).catch(() => null);
  }

  async recover() {
    let resumed = 0;
    let cleared = 0;
    let removed = 0;
    for (const row of await this.repository.all()) {
      const guild = this.app.client.guilds.cache.get(row.guildId);
      const state = guild?.voiceStates?.cache?.get(row.userId);
      if (!guild || state?.channelId !== row.channelId || state?.selfVideo) {
        await this.repository.clear(row.guildId, row.userId).catch(() => undefined);
        cleared += 1;
        continue;
      }
      this.pending.set(this.key(row.guildId, row.userId), row);
      if (remainingMs(row.deadlineAt, Date.now()) === 0) {
        await this.kick(guild, row.userId, row.channelId);
        removed += 1;
        continue;
      }
      this.arm(row.guildId, row.userId, row);
      resumed += 1;
    }
    this.app.logger.info({ resumed, cleared, removed }, "camera gate recovery complete");
    return { resumed, cleared, removed };
  }

  key(guildId, userId) {
    return `${guildId}:${userId}`;
  }
}

function cameraText(locale, key, variables = {}) {
  const source = String(locale ?? "").startsWith("ar") ? ar : en;
  const value = key.split(".").reduce((node, part) => (node ? node[part] : undefined), source);
  if (typeof value !== "string") return key;
  return value.replace(/\{(\w+)}/g, (match, name) =>
    variables[name] === undefined ? match : String(variables[name]),
  );
}

module.exports = { CameraGateService, cameraText };
