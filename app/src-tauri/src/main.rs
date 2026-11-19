// Empêche l'ouverture d'une console Windows en version finale. NE PAS SUPPRIMER.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    connector_lib::run()
}
