"""Small local workflow directory manager for ComfyUI."""
import asyncio
import os
import re
from pathlib import Path

from aiohttp import web
from server import PromptServer

WEB_DIRECTORY = "./web"
NODE_CLASS_MAPPINGS = {}
__all__ = ["WEB_DIRECTORY", "NODE_CLASS_MAPPINGS"]
routes = PromptServer.instance.routes
lock = asyncio.Lock()


def linked(p):
    return p.is_symlink() or getattr(p, "is_junction", lambda: False)()


def component(name):
    if (not isinstance(name, str) or not name or name.startswith(".")
            or re.search(r'[<>:"/\\|?*\x00-\x1f]', name)):
        raise ValueError("Invalid name. Use one visible path component.")
    return name


def locate(root, path):
    if not isinstance(path, str):
        raise ValueError("Invalid path.")
    target = root
    if path:
        for part in path.split("/"):
            target /= component(part)
            if linked(target):
                raise ValueError("Linked paths are unsupported.")
    return target


def operate(root, data):
    if linked(root):
        raise ValueError("Linked workflow directories are unsupported.")
    root.mkdir(parents=True, exist_ok=True)
    if data is None:
        folders, populated = [], set()
        def fail(error):
            raise error
        for base, dirs, names in os.walk(root, onerror=fail):
            parent = Path(base)
            dirs[:] = [d for d in dirs if not d.startswith(".") and not linked(parent / d)]
            folders.extend((parent / d).relative_to(root).as_posix() for d in dirs)
            if any(not f.startswith(".") and f.lower().endswith(".json")
                   and not linked(parent / f) and (parent / f).is_file() for f in names):
                while parent != root and parent not in populated:
                    populated.add(parent)
                    parent = parent.parent
        folders.sort(key=str.casefold)
        return {"folders": folders, "empty": [d for d in folders if root / d not in populated]}

    if not isinstance(data, dict):
        raise ValueError("Expected an object.")
    src = locate(root, data.get("path"))
    op = data.get("op")
    if op in ("create", "rename"):
        name = component(data.get("name"))
        if (name.strip() != name or name.endswith(".") or name.lower().endswith(".json")
                or re.fullmatch(r"(?i)(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?", name)):
            raise ValueError("Choose a valid folder name without trailing dots or spaces.")
        if not src.is_dir() or (op == "rename" and src == root):
            raise ValueError("Choose an existing folder.")
        dest = (src if op == "create" else src.parent) / name
    elif op in ("move", "check"):
        folder = locate(root, data.get("folder"))
        if not folder.is_dir() or not src.is_file() or src.suffix.lower() != ".json":
            raise ValueError("Choose an existing workflow and destination.")
        dest = folder / src.name
    else:
        raise ValueError("Unknown action.")
    if os.path.lexists(dest):
        raise FileExistsError()
    if op == "check":
        return {"available": True}
    if op == "create":
        dest.mkdir()
    else:
        src.rename(dest)
    return {"path": dest.relative_to(root).as_posix()}


@routes.get("/workflow-folders")
@routes.post("/workflow-folders")
async def handle(request):
    try:
        path = PromptServer.instance.user_manager.get_request_user_filepath(request, "workflows")
        if not path:
            raise KeyError()
        data = None
        if request.method == "POST":
            if request.content_type != "application/json":
                raise ValueError("Expected JSON.")
            data = await request.json()
            if data is None:
                raise ValueError("Missing action.")
        async with lock:
            result = await asyncio.to_thread(operate, Path(path), data)
        return web.json_response(result, headers={"Cache-Control": "no-store"})
    except KeyError:
        raise web.HTTPForbidden(text="Unknown user.")
    except FileExistsError:
        raise web.HTTPConflict(text="That name already exists at the destination.")
    except ValueError as err:
        raise web.HTTPBadRequest(text=str(err))
    except OSError as err:
        raise web.HTTPConflict(text=err.strerror or "Filesystem error. Refresh and try again.")
