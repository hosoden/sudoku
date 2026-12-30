import "./styles/app.css";
import { SudokuApp } from "./ui/sudoku-app";

const root = document.querySelector<HTMLElement>("#sudoku-app");
if (!root) throw new Error("The Sudoku app root element was not found.");

const app = new SudokuApp(root);
void app.initialize().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  root.textContent = `アプリを起動できませんでした: ${message}`;
});

globalThis.addEventListener("pagehide", () => app.dispose(), { once: true });
