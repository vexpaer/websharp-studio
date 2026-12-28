export const catalog = [
  "word",
  "ppt",
  "code",
  "video",
  "illustrator",
  "prompts",
  "index",
  "privacy",
  "agent",
  "quest",
] as const;
const text = { type: "string" },
  input = {
    type: "object",
    description: "Command arguments as described in commands[].input",
  };
const target = {
  type: "object",
  description: "Copy the complete target from the most recent result",
  properties: {
    tab: text,
    document: text,
    revision: { type: "integer" },
    app: text,
  },
  required: ["tab", "document", "revision", "app"],
  additionalProperties: false,
};
function tool(
  name: string,
  description: string,
  properties: Record<string, unknown>,
  required = Object.keys(properties),
) {
  return {
    type: "function" as const,
    function: {
      name,
      description,
      parameters: {
        type: "object",
        properties,
        required,
        additionalProperties: false,
      },
    },
  };
}
export const studioTools = [
  tool(
    "studio_list",
    "List available Studio apps and tabs connected to this conversation.",
    {},
  ),
  tool(
    "studio_open",
    "Open a visible Studio tab. Returns target and supported commands. Inspect before editing.",
    { app: { type: "string", enum: catalog } },
  ),
  tool(
    "studio_attach",
    "Attach using a one-time pairing code explicitly supplied by the user from the tab.",
    { token: text },
  ),
  tool(
    "studio_inspect",
    "Read current content and selection. Refresh this document's revision before changing it.",
    { target, input },
    ["target"],
  ),
  tool(
    "studio_invoke",
    "Run one command advertised by the tab. Pass exact target. Use openFile to let the user select a local file.",
    { target, command: text, input },
    ["target", "command"],
  ),
  tool(
    "studio_save",
    "Write the live document back only when the user requests saving. Wait for the tab's confirmation. Never treat download as disk save.",
    { target },
  ),
];
export function isStudio(name: string) {
  return studioTools.some((t) => t.function.name === name);
}
