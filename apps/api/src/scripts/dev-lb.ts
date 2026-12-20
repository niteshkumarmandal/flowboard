// A tiny development load balancer: sends each new request/connection to the next API server.
import http from "node:http";
import net from "node:net";

const LISTEN_PORT = Number(process.env.LB_PORT ?? 4100);
const TARGETS = (process.env.LB_TARGETS ?? "4000,4001").split(",").map(Number);

let counter = 0;
const nextTarget = (): number => TARGETS[counter++ % TARGETS.length] ?? 4000;

// Normal HTTP requests: forward and pipe the answer back.
const server = http.createServer((req, res) => {
    const upstream = http.request(
        {
            host: "localhost",
            port: nextTarget(),
            path: req.url,
            method: req.method,
            headers: req.headers,
        },
        (upstreamRes) => {
            res.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.headers);
            upstreamRes.pipe(res);
        },
    );
    upstream.on("error", () => {
        res.writeHead(502);
        res.end("Bad gateway");
    });
    req.pipe(upstream);
});

// WebSocket upgrades: connect to a server, replay the original request line and headers,
// then connect the two sockets together in both directions.
server.on("upgrade", (req, socket, head) => {
    const port = nextTarget();
    const upstream = net.connect(port, "localhost", () => {
        let raw = `${req.method} ${req.url} HTTP/${req.httpVersion}\r\n`;
        for (let i = 0; i < req.rawHeaders.length; i += 2) {
            raw += `${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}\r\n`;
        }
        upstream.write(`${raw}\r\n`);
        upstream.write(head);
        upstream.pipe(socket);
        socket.pipe(upstream);
    });
    upstream.on("error", () => socket.destroy());
    socket.on("error", () => upstream.destroy());
});

server.listen(LISTEN_PORT, () => {
    console.log(`dev load balancer on :${LISTEN_PORT} -> ${TARGETS.join(", ")}`);
});
