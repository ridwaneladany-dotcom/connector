; Étapes ajoutées à l'installeur de Connector (NSIS, installation pour tous les utilisateurs = droits admin).
;  - enregistre la DLL de la caméra virtuelle « Connector Camera » (lue par le service Frame Server de Windows)
;  - autorise Connector dans le pare-feu sur tous les réseaux (le Wi-Fi peut être déclaré « Public »)
; Désinstallation : l'inverse.

; Mise à jour : la DLL peut être encore chargée par Frame Server (elle ne peut alors pas être remplacée).
; Windows autorise à renommer un fichier en cours d'utilisation : on l'écarte, la nouvelle prend sa place.
!macro NSIS_HOOK_PREINSTALL
  Delete "$INSTDIR\ConnectorVCam.old.dll"
  IfFileExists "$INSTDIR\ConnectorVCam.dll" 0 +3
    Rename "$INSTDIR\ConnectorVCam.dll" "$INSTDIR\ConnectorVCam.old.dll"
    Delete "$INSTDIR\ConnectorVCam.old.dll"
!macroend

!macro NSIS_HOOK_POSTINSTALL
  DetailPrint "Enregistrement de la caméra virtuelle Connector Camera…"
  ExecWait '"$SYSDIR\regsvr32.exe" /s "$INSTDIR\ConnectorVCam.dll"'
  DetailPrint "Autorisation de Connector dans le pare-feu Windows…"
  ExecWait 'netsh advfirewall firewall delete rule name="Connector"'
  ExecWait 'netsh advfirewall firewall add rule name="Connector" dir=in action=allow program="$INSTDIR\connector.exe" enable=yes profile=any'
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  ExecWait '"$SYSDIR\regsvr32.exe" /u /s "$INSTDIR\ConnectorVCam.dll"'
  ExecWait 'netsh advfirewall firewall delete rule name="Connector"'
  Delete "$INSTDIR\ConnectorVCam.old.dll"
!macroend
