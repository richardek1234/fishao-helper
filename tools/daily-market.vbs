' Spustí tools/daily-market.sh cez Git Bash bez vyskakujúceho okna (volá ho Plánovač úloh Windows).
' Výstup ide do data/market.log.
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
root = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
bash = sh.ExpandEnvironmentStrings("%ProgramFiles%") & "\Git\bin\bash.exe"
If Not fso.FileExists(bash) Then WScript.Quit 1
If Not fso.FolderExists(root & "\data") Then fso.CreateFolder(root & "\data")
sh.CurrentDirectory = root
sh.Run """" & bash & """ -c ""tools/daily-market.sh >> data/market.log 2>&1""", 0, False
