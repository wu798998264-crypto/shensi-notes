"""Transfer a frozen installer using verified blocks from its public predecessor."""
import gzip
import hashlib
import json
import pathlib
import sys
import zipfile


def sha(data):
    return hashlib.sha256(data).hexdigest()


def blocks(path):
    blockmap = json.loads(gzip.decompress(pathlib.Path(str(path) + ".blockmap").read_bytes()))
    file, = blockmap["files"]
    assert blockmap["version"] == "2" and file["offset"] == 0
    offset = 0
    for key, size in zip(file["checksums"], file["sizes"], strict=True):
        assert size > 0
        yield key, offset, size
        offset += size
    assert offset == path.stat().st_size


def encode(base, target, delta):
    previous, current = base.read_bytes(), target.read_bytes()
    reusable = {(key, size): pos for key, pos, size in blocks(base)}
    changed = bytearray()
    spans = []
    for key, pos, size in blocks(target):
        source = reusable.get((key, size))
        if source is not None and previous[source:source+size] == current[pos:pos+size]:
            kind = "base"
        else:
            kind, source = "delta", len(changed)
            changed.extend(current[pos:pos+size])
        if spans and spans[-1][0] == kind and sum(spans[-1][1:]) == source:
            spans[-1][2] += size
        else:
            spans.append([kind, source, size])
    with zipfile.ZipFile(delta, "x", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("plan.json", json.dumps({"base": sha(previous), "result": sha(current), "size": len(current), "spans": spans}))
        archive.writestr("changed.bin", changed)
    print("Changed bytes", len(changed), "result SHA-256", sha(current))


def restore(base, delta, output):
    previous = base.read_bytes()
    with zipfile.ZipFile(delta) as archive:
        plan = json.loads(archive.read("plan.json"))
        changed = archive.read("changed.bin")
    assert sha(previous) == plan["base"]
    with output.open("xb") as handle:
        for kind, pos, size in plan["spans"]:
            source = {"base": previous, "delta": changed}[kind]
            assert pos >= 0 and size > 0 and pos + size <= len(source)
            handle.write(source[pos:pos+size])
    assert output.stat().st_size == plan["size"] and sha(output.read_bytes()) == plan["result"]
    print("Verified installer", plan["result"])


if __name__ == "__main__":
    {"encode": encode, "restore": restore}[sys.argv[1]](*map(pathlib.Path, sys.argv[2:]))
