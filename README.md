# Sudoku

A static, touch-friendly Sudoku app built with Vite and TypeScript. It uses no
runtime service or third-party assets.

## Local development

Install Node.js 22 or later, then run:

```sh
npm install
npm run dev
```

Run the unit tests and production build with:

```sh
npm test
npm run build
```

## Puzzle pools

The app loads puzzle pools from `public/puzzles/` first and uses a Web Worker
when a pool is unavailable or exhausted. Generate verified pools locally with:

```sh
npm run generate:puzzles -- --count 20 --difficulty all --max-attempts 1000
```

The generated `beginner.json`, `intermediate.json`, and `advanced.json` files
can be reviewed and committed to `public/puzzles/`. The in-app developer panel
can also generate and download replacement JSON pools.

## GitHub Pages

1. Push the repository to GitHub with the `main` branch. The workflow enables
   GitHub Pages and deploys the site automatically.
2. If repository or organization policy prevents automatic enablement, choose
   **GitHub Actions** in **Settings → Pages**, then rerun the workflow.
3. Open the Pages URL shown in the successful workflow deployment.

The Vite build uses relative asset paths, so the app also works at the
repository subpath used by GitHub Pages.
