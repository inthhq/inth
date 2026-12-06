// The one command an agent runs: node tool.mjs <port> <tool> [args...]
const [port, tool, ...args] = process.argv.slice(2);
const response = await fetch(`http://127.0.0.1:${port}`, {
	body: JSON.stringify({ args, tool }),
	headers: { authorization: `Bearer ${process.env.AGENT_BENCH_PASS}` },
	method: 'POST',
});
console.log(await response.text());
