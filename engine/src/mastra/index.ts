// Mastra instance wiring: registers the deterministic rebalance workflow and
// the advisory anomaly agent. The workflow's fund-moving path never depends
// on the agent — it runs identically whether or not the agent is registered.
import { Mastra } from "@mastra/core/mastra";
import { anomalyAgent } from "./agents/anomaly-agent.js";
import { rebalanceWorkflow } from "./workflows/rebalance.workflow.js";

export const mastra = new Mastra({
  workflows: { rebalanceWorkflow },
  agents: { anomalyAgent },
});
