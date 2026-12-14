# ComfyUI Workflow Folders

Organize saved JSON workflows directly in ComfyUI’s built-in **Workflows → Browse** sidebar. Create nested folders, rename them, drag workflows between folders, or Ctrl-click several workflows to move them together. Search results support the same move controls.

**Version 3.2** · No extra Python packages or build step required.

## Preview

<p align="center">
  <img src="workflow-folders-example.png" alt="ComfyUI Workflows sidebar showing organized workflow folders and the New folder button" width="650">
</p>

## Installation

Choose one of the following installation methods.

### Option 1: Git Clone (Manual)

1. Open a terminal or command prompt.
2. Navigate to your ComfyUI `custom_nodes` directory:

   ```bash
   cd /path/to/ComfyUI/custom_nodes
   ```

3. Clone the repository:

   ```bash
   git clone https://github.com/Poss0m/ComfyUI-WorkflowFolders.git
   ```

### Option 2: ComfyUI Manager

1. Open **ComfyUI Manager**.
2. Open **Custom Nodes Manager**.
3. Click **Install from Git**.
4. Paste the following repository URL:

   ```text
   https://github.com/Poss0m/ComfyUI-WorkflowFolders
   ```

5. Confirm the installation and wait for it to finish.

### After Installation

1. Restart ComfyUI.
2. Hard-refresh your browser using **Ctrl + F5**.
3. Open the **Workflows** sidebar using **W**.

The extension should now be available under **Workflows → Browse**.

**Note:** No additional Python packages or build steps are required. To update a manual Git installation, navigate into the extension directory and run `git pull`. Only install one copy of the extension.

> **Back up your workflows before organizing them.** Moves and renames change real files in the current user’s workflows directory. Save any edits in other browser sessions and close affected tabs there first.

## Workflows → Browse

With search cleared, Browse shows all saved workflows. Click New folder in its heading, or hover over a folder to create a subfolder or rename it. Click a folder to expand or collapse it.

- Drag a saved JSON workflow onto a folder, including an empty or collapsed folder. Drop on the Browse heading to return it to the top level. Dropping moves the file immediately.
- Right-click a workflow for Move to folder… or, inside a folder, Move to root.
- The folder-with-arrow button on hover also opens the destination picker.

## Move multiple workflows

Ctrl-click each saved workflow in Browse or search results to toggle its blue highlight without opening it. On macOS use Command-click. Right-click a highlighted workflow and choose Move to folder… (count). Review the paths and destination, then click Move.

Escape, a normal workflow click, or changing the search clears the selection. Collapsing a folder keeps its selection. Right-clicking an unselected workflow switches to that workflow. Native actions like Delete and Rename and direct drag-and-drop still operate on one workflow.

Files move individually. Files already in the destination stay there. Name conflicts and other failed moves are reported at the end, and successful moves remain in place. If two selected files share a name, the first successful move takes that name.

## Search results

While a search is active, drag a saved workflow onto a visible folder or right-click it for the same move options. If the filter hides your destination, drag the workflow onto “Drop here to choose a folder…” above the results. The picker includes all folders, including empty ones and the root when applicable. Search stays active. A moved workflow may disappear from the results if its new path no longer matches.

## Open tabs

For individual files, the extension uses ComfyUI's native workflow rename operation when available. An open tab follows the file. Unsaved edits stay in memory until you save. Save before refreshing the browser. If the frontend cannot track the move, the extension asks you to close the workflow first.

Save and close affected tabs before renaming a folder. Folder renames move the entire directory, including non-workflow files. Bookmarks and external references may need updating. Other browser sessions cannot be checked, so close affected tabs there too.

## Compatibility

For self-hosted ComfyUI. Tested in Chromium with frontend 1.61.20, the extension's actual routes, and simulated ComfyUI server endpoints. The controls depend on Browse and context menu markup that may change in future versions. Cloud projects and custom frontends are unsupported.

Back up important workflows. The extension rejects existing destinations and skips hidden paths and symbolic links. Refresh Workflows after external changes. To uninstall, remove the extension folder and restart. The folders and files stay in place.


## More
Written by GPT-6.3 Astra Medium

## License
[MIT](LICENSE)
