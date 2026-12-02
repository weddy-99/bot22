const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MessageFlags,
  TextDisplayBuilder,
} = require("discord.js");
const { InteractionResponder } = require("../src/interactions/interaction-responder");

function fakeInteraction() {
  const calls = { deferReply: [], editReply: [], reply: [], followUp: [] };
  const interaction = {
    deferred: false,
    replied: false,
    calls,
    async deferReply(options = {}) {
      calls.deferReply.push(options);
      interaction.deferred = true;
    },
    async editReply(payload) {
      calls.editReply.push(payload);
      return {};
    },
    async reply(payload) {
      calls.reply.push(payload);
      interaction.replied = true;
    },
    async followUp(payload) {
      calls.followUp.push(payload);
      return {};
    },
  };
  return interaction;
}

function componentsV2Payload() {
  return {
    flags: MessageFlags.IsComponentsV2,
    components: [
      new ContainerBuilder().addTextDisplayComponents(new TextDisplayBuilder().setContent("board")),
    ],
    files: [],
  };
}

function legacyPayload() {
  return {
    components: [
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId("community:test")
          .setLabel("click")
          .setStyle(ButtonStyle.Primary),
      ),
    ],
  };
}

function hasFlag(value, flag) {
  return Boolean(Number(value ?? 0) & flag);
}

describe("InteractionResponder Components V2 deferral", () => {
  it("includes the V2 flag on the deferred callback when declared", async () => {
    const interaction = fakeInteraction();
    const responder = new InteractionResponder(interaction);
    responder.useComponentsV2();

    await responder.defer("public");

    expect(interaction.calls.deferReply).toHaveLength(1);
    expect(hasFlag(interaction.calls.deferReply[0].flags, MessageFlags.IsComponentsV2)).toBe(true);
    expect(hasFlag(interaction.calls.deferReply[0].flags, MessageFlags.Ephemeral)).toBe(false);
  });

  it("defers non-V2 handlers without the V2 flag", async () => {
    const interaction = fakeInteraction();
    const responder = new InteractionResponder(interaction);

    await responder.defer("private");

    expect(interaction.calls.deferReply).toHaveLength(1);
    expect(interaction.calls.deferReply[0].flags).toBe(MessageFlags.Ephemeral);
  });

  it("keeps the V2 flag and components when editing the deferred reply", async () => {
    const interaction = fakeInteraction();
    const responder = new InteractionResponder(interaction);
    responder.useComponentsV2();
    const payload = componentsV2Payload();

    await responder.defer("public");
    await responder.reply({ ...payload, visibility: "public" });

    expect(interaction.calls.editReply).toHaveLength(1);
    const edit = interaction.calls.editReply[0];
    expect(edit.flags).toBe(MessageFlags.IsComponentsV2);
    expect(edit.components).toBe(payload.components);
    expect(edit.files).toBe(payload.files);
    expect(edit.content).toBeUndefined();
  });

  it("strips ephemeral but keeps the V2 flag on a private deferred edit", async () => {
    const interaction = fakeInteraction();
    const responder = new InteractionResponder(interaction);
    responder.useComponentsV2();

    await responder.defer("private");
    await responder.reply(componentsV2Payload());

    expect(interaction.calls.editReply[0].flags).toBe(MessageFlags.IsComponentsV2);
  });

  it("leaves legacy payload edits unchanged", async () => {
    const interaction = fakeInteraction();
    const responder = new InteractionResponder(interaction);
    const payload = legacyPayload();

    await responder.defer("public");
    await responder.reply(payload);

    const edit = interaction.calls.editReply[0];
    expect(edit.flags).toBeUndefined();
    expect(edit.components).toBe(payload.components);
  });
});
