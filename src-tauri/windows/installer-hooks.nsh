; NSIS installer hooks for WHISK FLOW (com.whiskflow.app)
; Automatically creates Desktop and Start Menu shortcuts ("Whisk Flow") with the custom app icon.

!macro NSIS_HOOK_POSTINSTALL
  ; Create Start Menu folder & shortcut
  CreateDirectory "$SMPROGRAMS\Whisk Flow"
  CreateShortCut "$SMPROGRAMS\Whisk Flow\Whisk Flow.lnk" "$INSTDIR\whisk-flow.exe" "" "$INSTDIR\whisk-flow.exe" 0

  ; Create Desktop shortcut automatically
  CreateShortCut "$DESKTOP\Whisk Flow.lnk" "$INSTDIR\whisk-flow.exe" "" "$INSTDIR\whisk-flow.exe" 0
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  Delete "$DESKTOP\Whisk Flow.lnk"
  Delete "$SMPROGRAMS\Whisk Flow\Whisk Flow.lnk"
  RMDir "$SMPROGRAMS\Whisk Flow"
!macroend
