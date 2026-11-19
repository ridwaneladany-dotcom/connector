; Étapes ajoutées à l'installeur de Connector (NSIS, installation pour tous les utilisateurs = droits admin).
;  - enregistre la DLL de la caméra virtuelle « Connector Camera » (lue par le service Frame Server de Windows)
;  - autorise Connector dans le pare-feu sur tous les réseaux (le Wi-Fi peut être déclaré « Public »)
; Désinstallation : l'inverse.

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
!macroend
