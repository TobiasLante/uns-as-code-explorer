; 0.2.21 (owner 18.11.2026: "neben den balken den status text, was gerade gemacht wird"): the Windows setup says, next to its progress
; bar, which of its four steps runs. electron-builder's install section switches the detail text off (SetDetailsPrint none); its hooks
; switch it on for one line (textonly) and off again, so no detail list appears. Included by builder-config.mjs (nsis.include).

; step 1 — the install page opens: the installer checks the Explorer is closed and removes the previous version
!macro customPageAfterChangeDir
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW uxInstFilesShow
  Function uxInstFilesShow
    FindWindow $0 "#32770" "" $HWNDPARENT
    GetDlgItem $0 $0 1006
    SendMessage $0 ${WM_SETTEXT} 0 "STR:Step 1 of 4 · Checking the Explorer is closed, removing the previous version…"
  FunctionEnd
!macroend

; step 2 — after the previous version: electron-builder's own check of its uninstaller, kept as it is, then the long step
!macro customUnInstallCheck
  IfErrors 0 +3
  DetailPrint `Uninstall was not successful. Not able to launch uninstaller!`
  Return

  ${if} $R0 != 0
    MessageBox MB_OK|MB_ICONEXCLAMATION "$(uninstallFailed): $R0"
    DetailPrint `Uninstall was not successful. Uninstaller error code: $R0.`
    SetErrorLevel 2
    Quit
  ${endif}

  SetDetailsPrint textonly
  DetailPrint "Step 2 of 4 · Unpacking the app files — the longest step, about a minute…"
  SetDetailsPrint none
!macroend

; step 3 — the files are in place
!macro customFiles_x64
  SetDetailsPrint textonly
  DetailPrint "Step 3 of 4 · Creating the shortcuts and the entry in Windows' installed apps…"
  SetDetailsPrint none
!macroend

; step 4 — done
!macro customInstall
  SetDetailsPrint textonly
  DetailPrint "Step 4 of 4 · Done — ${PRODUCT_NAME} ${VERSION} is installed."
  SetDetailsPrint none
!macroend
