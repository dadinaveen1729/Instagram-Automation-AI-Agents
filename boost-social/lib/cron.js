// One scheduler run, for hosts that call the app on a timer in place of a loop.
export async function runCron(agent) {
  await agent.recover();
  const made = await agent.autopilot();
  await agent.publishDue();
  return { made };
}
