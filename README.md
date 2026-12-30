# Code Tree · Directory Tree Generator

Explore a directory tree in the Electron desktop app and export it as plain text or Markdown. The CLI uses the same reader, filters and output formats.

## Features

- Search file names and included content, collapse branches and inspect a built-in sample.
- Limit depth, show folders only, hide dotfiles or skip common dependency folders.
- Keep specific paths visible while blocking their contents.
- Include text from selected file types and update exports when files change.
- Save settings as reusable JSON presets for the desktop app and CLI.

## Installation

### Prerequisites

- Node.js 22 or newer
- npm or yarn

### Install Dependencies

```bash
npm install
```

## Usage

### GUI Application

Launch the Electron application:

```bash
npm start
```

1. Explore the built-in **Sample** or replace it by dropping folders into **Source folders** or clicking **browse**. The sample stays in memory and is never saved as a source.
2. Leave **File extensions** blank for names only. To include text, click a suggested extension or type several (for example, `.js, .ts`) and press Enter.
3. Add or drop files and folders under **Blocked paths** to keep their names while skipping their contents.
4. Open **Filters** below the preview to limit depth, hide dotfiles, skip dependency folders or show only folders. A depth of 1 shows the source and its immediate children.
5. Click a folder or a file with included text to fold it. Use **Ctrl+F** to find text and **Enter** or **Shift+Enter** to move between matches. Closing search restores folded branches.
6. Choose **TXT** or **Markdown**. **Copy** includes folded branches and omits icons and line numbers. The preview and counts cover up to 1,500 rows or 128 KiB. A partial Markdown preview still closes the code block.
7. Choose an output folder or select **Generate tree** to pick one when saving. Each source gets a complete filtered `<folder>_tree.txt` or `<folder>_tree.md` file. **Show in folder** locates the first saved file.

**Live monitoring** updates saved trees when files change. Generate once to begin monitoring. Changing the sources, filters or destination, loading a preset, or restarting the app pauses updates until the next export.

The app remembers your settings and theme. Use Ctrl+O to load a JSON preset, Ctrl+S to save one, Ctrl+Enter to generate, and Esc to leave expanded preview. Use Command in place of Ctrl on macOS.

### CLI Tool

Run the command-line interface:

```bash
npm run cli -- -d /path/to/directory
```

Or use the installed binary after building:

```bash
directory-tree-generator -d /path/to/directory [options]
```

#### CLI Options

| Option | Description | Default |
|--------|-------------|---------|
| `-d, --directories <paths...>` | Source folders, required unless provided by a preset | - |
| `-o, --output <directory>` | Output directory for tree files | Current directory |
| `-e, --extensions <exts...>` | Allowed file extensions to include content for | None (names only) |
| `-b, --blocked <paths...>` | Paths to block from tree generation | None |
| `-r, --recursive` | Generate tree recursively | true |
| `-f, --format <format>` | Plain text (`txt`) or a fenced Markdown code block (`md`) | `txt` |
| `--depth <levels>` | Maximum levels below each source, 1–99 or 0 for unlimited | 0 |
| `--folders-only` | Omit files | false |
| `--hide-hidden` | Omit names starting with a dot | false |
| `--skip-dependencies` | Omit `node_modules`, `vendor`, `.venv` and `__pycache__` at any level | false |
| `-i, --import <file>` | Import preset configuration from JSON file | None |

#### Importing Presets

You can import a preset configuration from a JSON file using the `--import` or `-i` option. The JSON file should contain the following optional fields:

```json
{
  "directories": ["/path/to/directory"],
  "allowed_extensions": [".js", ".ts", ".json"],
  "blocked_paths": ["node_modules", ".git"],
  "output_directory": "/path/to/output",
  "format": "md",
  "max_depth": 3,
  "folders_only": false,
  "hide_hidden": false,
  "skip_dependencies": true
}
```

Usage:

```bash
directory-tree-generator -i preset.json
```

CLI options override imported values. Relative blocked paths resolve under each source. For compatibility the CLI also honors blocks relative to the working directory when they fall inside a source. Use absolute paths to block a specific location. Filters omit matching entries entirely. Blocks retain their names.

#### CLI Examples

```bash
# Generate tree for a single directory
directory-tree-generator -d /home/user/project

# Generate tree with specific extensions
directory-tree-generator -d /home/user/project -e .js .ts .json

# Create a compact Markdown tree for a README
directory-tree-generator -d /home/user/project --format md --depth 3 --hide-hidden --skip-dependencies

# Block specific paths
directory-tree-generator -d /home/user/project -b node_modules .git

# Specify output directory
directory-tree-generator -d /home/user/project -o /tmp/trees

# Combine multiple options
directory-tree-generator -d /home/user/project -e .js .py -b node_modules __pycache__ -o ./output

# Import preset configuration
directory-tree-generator -i preset.json

# Import preset and override specific options
directory-tree-generator -i preset.json -d /override/path -e .md
```

## Testing and building

Run the tree reader, export and CLI tests with `npm test`. Run `npm run test:desktop` on a graphical desktop to exercise the Electron UI with a temporary profile and test folders.

Build the distributable package:

```bash
npm run dist
```

Builds go into `dist/`. The Linux target is a `.deb` package.

## Project Structure

```
directory-tree-generator/
├── src/
│   ├── main.js          # Electron main process
│   ├── preload.js       # Preload script for IPC
│   ├── renderer.js      # Frontend logic
│   ├── preview.js       # Search and folding
│   ├── tree.js          # Shared preview and export reader
│   ├── sample.js        # In-memory sample project
│   ├── folder.svg       # Source drop target artwork
│   ├── preview.svg      # Empty preview illustration
│   ├── index.html       # Main HTML file
│   ├── style.css        # Stylesheet
│   └── cli.js           # Command-line interface
├── dist/                # Build output directory
├── package.json         # Project configuration
└── README.md            # This file
```

## License

ISC

## Author

Your Name <your.email@example.com>
