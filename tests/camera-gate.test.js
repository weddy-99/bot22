const ar = require("../src/modules/tempvc/locales/ar.json");
const {
  ACTIONS,
  clampGrace,
  deadlineFrom,
  decide,
  remainingMs,
} = require("../src/modules/tempvc/utils/camera-gate-machine");
const { CameraGateService } = require("../src/modules/tempvc/services/camera-gate.service");

const GUILD_ID = "g1";
const ROOM_ID = "room-1";
const CREATOR_ID = "creator-1";
const USER_ID = "u1";
const WARN_TEXT = ar.camera.dm_warn;
const KICK_TEXT = ar.camera.dm_kick;
const MENTION_TEXT = ar.camera.mention.replace("{user}", `<@${USER_ID}>`);
const MENTION_KICK_TEXT = ar.camera.mention_kick.replace("{user}", `<@${USER_ID}>`);

describe("camera gate machine", () => {
  it("does nothing when the member is outside the room", () => {
    expect(decide({ pending: null, inRoom: false, cameraOn: false, now: 0 })).toBe(ACTIONS.NONE);
  });

  it("starts a window when the camera is off inside the room", () => {
    expect(decide({ pending: null, inRoom: true, cameraOn: false, now: 0 })).toBe(ACTIONS.START);
  });

  it("does nothing when the camera is already on", () => {
    expect(decide({ pending: null, inRoom: true, cameraOn: true, now: 0 })).toBe(ACTIONS.NONE);
  });

  it("cancels a pending window when the camera opens", () => {
    const pending = { deadlineAt: new Date(60_000) };
    expect(decide({ pending, inRoom: true, cameraOn: true, now: 10_000 })).toBe(ACTIONS.CANCEL);
  });

  it("waits while the deadline is still in the future", () => {
    const pending = { deadlineAt: new Date(60_000) };
    expect(decide({ pending, inRoom: true, cameraOn: false, now: 59_999 })).toBe(ACTIONS.NONE);
  });

  it("removes once the deadline is reached", () => {
    const pending = { deadlineAt: new Date(60_000) };
    expect(decide({ pending, inRoom: true, cameraOn: false, now: 60_000 })).toBe(ACTIONS.KICK);
  });

  it("cancels when the member left the room with a pending window", () => {
    const pending = { deadlineAt: new Date(60_000) };
    expect(decide({ pending, inRoom: false, cameraOn: false, now: 1_000 })).toBe(ACTIONS.CANCEL);
  });

  it("clamps the grace window", () => {
    expect(clampGrace(undefined)).toBe(60);
    expect(clampGrace(5)).toBe(30);
    expect(clampGrace(9_000)).toBe(600);
    expect(clampGrace("90")).toBe(90);
  });

  it("builds deadlines and remaining time", () => {
    const deadline = deadlineFrom(1_000, 60);
    expect(deadline.getTime()).toBe(61_000);
    expect(remainingMs(deadline, 31_000)).toBe(30_000);
    expect(remainingMs(deadline, 90_000)).toBe(0);
  });
});

describe("camera gate service", () => {
  let app;
  let service;
  let member;
  let guild;
  let store;

  function createFakePrisma() {
    const rows = new Map();
    const key = (guildId, userId) => `${guildId}:${userId}`;
    return {
      rows,
      cameraGatePending: {
        findMany: async () => [...rows.values()],
        findUnique: async ({ where }) =>
          rows.get(key(where.guildId_userId.guildId, where.guildId_userId.userId)) ?? null,
        upsert: async ({ where, create, update }) => {
          const composite = where.guildId_userId;
          const rowKey = key(composite.guildId, composite.userId);
          const row = rows.has(rowKey) ? { ...rows.get(rowKey), ...update } : { ...create };
          rows.set(rowKey, row);
          return row;
        },
        deleteMany: async ({ where }) => {
          const rowKey = key(where.guildId, where.userId);
          const existed = rows.delete(rowKey);
          return { count: existed ? 1 : 0 };
        },
      },
    };
  }

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-22T06:00:00.000Z"));
    member = {
      id: USER_ID,
      user: { bot: false, send: vi.fn(async () => undefined) },
      voice: { channelId: ROOM_ID, disconnect: vi.fn(async () => undefined) },
    };
    guild = {
      id: GUILD_ID,
      members: { cache: new Map([[USER_ID, member]]) },
      voiceStates: { cache: new Map([[USER_ID, { channelId: ROOM_ID, selfVideo: false }]]) },
      channels: {
        cache: new Map([
          [
            ROOM_ID,
            {
              id: ROOM_ID,
              send: vi.fn(async () => undefined),
              toString: () => `<#${ROOM_ID}>`,
            },
          ],
        ]),
      },
    };
    const prisma = createFakePrisma();
    store = prisma.rows;
    app = {
      prisma,
      config: { defaultLocale: "en-US" },
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      client: { guilds: { cache: new Map([[GUILD_ID, guild]]) } },
      services: {
        tempVoice: {
          config: async () => ({
            guildId: GUILD_ID,
            cameraChannelId: ROOM_ID,
            cameraGraceSeconds: 60,
            creatorChannelId: CREATOR_ID,
          }),
          guildLocale: async () => "ar",
          room: async () => null,
        },
      },
    };
    service = new CameraGateService(app);
    await service.start();
  });

  function state(channelId, selfVideo) {
    return { channelId, selfVideo, member, guild };
  }

  it("warns right away when a member joins with the camera off", async () => {
    const action = await service.handleVoiceStateUpdate(state(null, false), state(ROOM_ID, false));

    expect(action).toBe(ACTIONS.START);
    expect(store.size).toBe(1);
    expect(member.user.send).toHaveBeenCalledTimes(1);
    expect(member.user.send).toHaveBeenCalledWith({ content: WARN_TEXT });
    expect(service.pending.size).toBe(1);
  });

  it("does nothing when the member joins with the camera on", async () => {
    guild.voiceStates.cache.set(USER_ID, { channelId: ROOM_ID, selfVideo: true });

    const action = await service.handleVoiceStateUpdate(state(null, false), state(ROOM_ID, true));

    expect(action).toBe(ACTIONS.NONE);
    expect(store.size).toBe(0);
    expect(member.user.send).not.toHaveBeenCalled();
  });

  it("removes the member and explains why after the single 60 second window", async () => {
    await service.handleVoiceStateUpdate(state(null, false), state(ROOM_ID, false));

    await vi.advanceTimersByTimeAsync(59_000);
    expect(member.voice.disconnect).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1_000);
    expect(member.voice.disconnect).toHaveBeenCalledTimes(1);
    expect(member.user.send).toHaveBeenLastCalledWith({ content: KICK_TEXT });
    expect(store.size).toBe(0);
    expect(service.pending.size).toBe(0);
  });

  it("cancels the window when the camera opens in time", async () => {
    await service.handleVoiceStateUpdate(state(null, false), state(ROOM_ID, false));
    await vi.advanceTimersByTimeAsync(30_000);

    guild.voiceStates.cache.set(USER_ID, { channelId: ROOM_ID, selfVideo: true });
    const action = await service.handleVoiceStateUpdate(
      state(ROOM_ID, false),
      state(ROOM_ID, true),
    );

    expect(action).toBe(ACTIONS.CANCEL);
    expect(store.size).toBe(0);

    await vi.advanceTimersByTimeAsync(120_000);
    expect(member.voice.disconnect).not.toHaveBeenCalled();
  });

  it("cancels when the member leaves the room", async () => {
    await service.handleVoiceStateUpdate(state(null, false), state(ROOM_ID, false));

    guild.voiceStates.cache.set(USER_ID, { channelId: null, selfVideo: false });
    const action = await service.handleVoiceStateUpdate(state(ROOM_ID, false), state(null, false));

    expect(action).toBe(ACTIONS.CANCEL);
    expect(store.size).toBe(0);

    await vi.advanceTimersByTimeAsync(120_000);
    expect(member.voice.disconnect).not.toHaveBeenCalled();
  });

  it("starts a fresh window when the camera is switched off while inside", async () => {
    await service.handleVoiceStateUpdate(state(null, false), state(ROOM_ID, true));
    expect(store.size).toBe(0);

    await vi.advanceTimersByTimeAsync(300_000);
    guild.voiceStates.cache.set(USER_ID, { channelId: ROOM_ID, selfVideo: false });
    const action = await service.handleVoiceStateUpdate(
      state(ROOM_ID, true),
      state(ROOM_ID, false),
    );

    expect(action).toBe(ACTIONS.START);
    expect(store.size).toBe(1);

    await vi.advanceTimersByTimeAsync(59_000);
    expect(member.voice.disconnect).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1_000);
    expect(member.voice.disconnect).toHaveBeenCalledTimes(1);
  });

  it("keeps going after a restart with time left", async () => {
    await service.handleVoiceStateUpdate(state(null, false), state(ROOM_ID, false));
    await vi.advanceTimersByTimeAsync(20_000);
    service.stop();

    const restarted = new CameraGateService(app);
    await restarted.start();
    const result = await restarted.recover();

    expect(result).toEqual({ resumed: 1, cleared: 0, removed: 0 });
    expect(member.voice.disconnect).not.toHaveBeenCalled();
    expect(member.user.send).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(39_000);
    expect(member.voice.disconnect).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1_000);
    expect(member.voice.disconnect).toHaveBeenCalledTimes(1);
  });

  it("removes right away after a restart when the deadline already passed", async () => {
    await service.handleVoiceStateUpdate(state(null, false), state(ROOM_ID, false));
    await vi.advanceTimersByTimeAsync(10_000);
    service.stop();

    await vi.advanceTimersByTimeAsync(120_000);

    const restarted = new CameraGateService(app);
    await restarted.start();
    const result = await restarted.recover();

    expect(result).toEqual({ resumed: 0, cleared: 0, removed: 1 });
    expect(member.voice.disconnect).toHaveBeenCalledTimes(1);
    expect(member.user.send).toHaveBeenCalledTimes(2);
    expect(member.user.send).toHaveBeenLastCalledWith({ content: KICK_TEXT });
    expect(store.size).toBe(0);
  });

  it("drops the row after a restart when the camera is on again", async () => {
    await service.handleVoiceStateUpdate(state(null, false), state(ROOM_ID, false));
    service.stop();
    guild.voiceStates.cache.set(USER_ID, { channelId: ROOM_ID, selfVideo: true });

    const restarted = new CameraGateService(app);
    await restarted.start();
    const result = await restarted.recover();

    expect(result).toEqual({ resumed: 0, cleared: 1, removed: 0 });
    expect(store.size).toBe(0);
  });

  it("mentions the member in the room when the DM cannot be delivered", async () => {
    member.user.send = vi.fn(async () => {
      throw new Error("Cannot send messages to this user");
    });
    const channel = guild.channels.cache.get(ROOM_ID);

    const action = await service.handleVoiceStateUpdate(state(null, false), state(ROOM_ID, false));
    expect(action).toBe(ACTIONS.START);
    expect(app.logger.warn).toHaveBeenCalled();
    expect(channel.send).toHaveBeenCalledTimes(1);
    expect(channel.send).toHaveBeenCalledWith({ content: MENTION_TEXT });

    await vi.advanceTimersByTimeAsync(60_000);
    expect(member.voice.disconnect).toHaveBeenCalledTimes(1);
    expect(channel.send).toHaveBeenCalledTimes(2);
    expect(channel.send).toHaveBeenLastCalledWith({ content: MENTION_KICK_TEXT });
  });

  it("does not mention the room when the DM is delivered", async () => {
    const channel = guild.channels.cache.get(ROOM_ID);

    await service.handleVoiceStateUpdate(state(null, false), state(ROOM_ID, false));
    await vi.advanceTimersByTimeAsync(60_000);

    expect(member.user.send).toHaveBeenCalledTimes(2);
    expect(channel.send).not.toHaveBeenCalled();
  });

  it("runs one window per member without mixing them up", async () => {
    const second = {
      id: "u2",
      user: { bot: false, send: vi.fn(async () => undefined) },
      voice: { channelId: ROOM_ID, disconnect: vi.fn(async () => undefined) },
    };
    guild.members.cache.set(second.id, second);
    guild.voiceStates.cache.set(second.id, { channelId: ROOM_ID, selfVideo: false });

    await service.handleVoiceStateUpdate(state(null, false), state(ROOM_ID, false));
    await vi.advanceTimersByTimeAsync(20_000);
    await service.handleVoiceStateUpdate(
      { channelId: null, selfVideo: false, member: second, guild },
      { channelId: ROOM_ID, selfVideo: false, member: second, guild },
    );

    expect(member.user.send).toHaveBeenCalledTimes(1);
    expect(second.user.send).toHaveBeenCalledTimes(1);
    expect(store.size).toBe(2);

    await vi.advanceTimersByTimeAsync(40_000);
    expect(member.voice.disconnect).toHaveBeenCalledTimes(1);
    expect(second.voice.disconnect).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(20_000);
    expect(second.voice.disconnect).toHaveBeenCalledTimes(1);
    expect(store.size).toBe(0);
  });

  it("does not send the warning twice for the same window", async () => {
    await service.handleVoiceStateUpdate(state(null, false), state(ROOM_ID, false));
    await service.handleVoiceStateUpdate(state(ROOM_ID, false), state(ROOM_ID, false));
    await service.handleVoiceStateUpdate(state(ROOM_ID, false), state(ROOM_ID, false));

    expect(member.user.send).toHaveBeenCalledTimes(1);
    expect(store.size).toBe(1);
  });

  it("starts over when the member leaves and comes back", async () => {
    await service.handleVoiceStateUpdate(state(null, false), state(ROOM_ID, false));
    await vi.advanceTimersByTimeAsync(50_000);

    guild.voiceStates.cache.set(USER_ID, { channelId: null, selfVideo: false });
    await service.handleVoiceStateUpdate(state(ROOM_ID, false), state(null, false));
    expect(store.size).toBe(0);

    guild.voiceStates.cache.set(USER_ID, { channelId: ROOM_ID, selfVideo: false });
    await service.handleVoiceStateUpdate(state(null, false), state(ROOM_ID, false));

    expect(store.size).toBe(1);
    expect(member.user.send).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(59_000);
    expect(member.voice.disconnect).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1_000);
    expect(member.voice.disconnect).toHaveBeenCalledTimes(1);
  });

  it("drops every timer when the service stops", async () => {
    await service.handleVoiceStateUpdate(state(null, false), state(ROOM_ID, false));
    service.stop();

    await vi.advanceTimersByTimeAsync(300_000);

    expect(member.voice.disconnect).not.toHaveBeenCalled();
    expect(service.timers.size).toBe(0);
    expect(store.size).toBe(1);
  });

  it("ignores rooms other than the camera room", async () => {
    const action = await service.handleVoiceStateUpdate(state(null, false), {
      channelId: "other-room",
      selfVideo: false,
      member,
      guild,
    });

    expect(action).toBe(ACTIONS.NONE);
    expect(store.size).toBe(0);
  });

  it("does nothing when no camera room is configured", async () => {
    app.services.tempVoice.config = async () => ({ guildId: GUILD_ID, cameraChannelId: null });

    const action = await service.handleVoiceStateUpdate(state(null, false), state(ROOM_ID, false));

    expect(action).toBe(ACTIONS.NONE);
    expect(store.size).toBe(0);
  });
});
