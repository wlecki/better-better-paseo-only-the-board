# Better Better Paseo

This fork of [Better Paseo](https://github.com/RoundRedDot/better-paseo) keeps only the task board. Open **Tasks** in the sidebar or choose **Open Tasks** in Command Center. Each card shows an agent and its status.

Search across projects, answer questions, review permission requests, rename tasks or stop a run. Prompts and replies appear as plain text. Open the agent in Paseo to continue the conversation. The plugin leaves chat, the composer and file previews to Paseo.

## Settings

If you use Better Paseo, turn off its Tasks board to avoid duplicate shortcuts. This fork keeps its own settings and read marks.

The sidebar defaults to **Overview** on supported devices. It keeps task history up to date while the board is closed. For a shortcut without live updates, choose **Classic** and set **Sidebar entry count** to **Hidden** in **Board settings**.

## Data and actions

The board reads agent status, workspace details and conversation history from Paseo. It can read local session records and start a provider’s local service to show usage and subagent details. Some actions use the Paseo CLI. Restoring an archived task can also restore its workspace.

The plugin saves task state on the host and layout preferences on each device. It syncs host colors and icons across devices through your Paseo hosts.
