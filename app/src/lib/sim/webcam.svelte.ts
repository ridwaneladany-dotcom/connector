// Réglages du mode Webcam (PRD F2).
class Webcam {
  enabled = $state(true);
  rotation = $state<0 | 90 | 180 | 270>(0);
  portraitMode = $state<"entier" | "remplir">("entier");
  apps = $state(["Teams"]); // apps qui utilisent la caméra en ce moment (simulé)
}
export const webcam = new Webcam();
