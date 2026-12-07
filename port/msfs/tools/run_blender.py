# Send a Python script to the running Blender MCP socket (127.0.0.1:9876).
import json, os, socket, sys
HOST = "127.0.0.1"
PORT = 9876
def send_code(code, timeout=600):
    payload = json.dumps({"type": "execute_code", "params": {"code": code}}).encode("utf-8")
    with socket.create_connection((HOST, PORT), timeout=timeout) as s:
        s.settimeout(timeout)
        s.sendall(payload)
        chunks = []
        while True:
            b = s.recv(65536)
            if not b:
                break
            chunks.append(b)
            try:
                return json.loads(b"".join(chunks).decode("utf-8"))
            except json.JSONDecodeError:
                continue
    raise RuntimeError("Blender MCP closed connection without a valid JSON response")
def main():
    if len(sys.argv) < 2:
        print("usage: run_blender.py <script.py> [call_expr]", file=sys.stderr)
        sys.exit(2)
    path = os.path.abspath(sys.argv[1])
    tail = sys.argv[2] if len(sys.argv) > 2 else ""
    code = (
        f"ns = {{'__file__': {path!r}, '__name__': '__blender_mcp__'}}\n"
        f"exec(open({path!r}, encoding='utf-8').read(), ns)\n"
        + (tail + "\n" if tail else "")
    )
    resp = send_code(code)
    status = resp.get("status")
    result = resp.get("result")
    if isinstance(result, dict) and "result" in result:
        print(result["result"])
    else:
        print(json.dumps(resp, ensure_ascii=False, indent=2))
    if status != "success":
        sys.exit(1)
if __name__ == "__main__":
    main()
