Set ws = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
ws.CurrentDirectory = fso.GetParentFolderName(WScript.ScriptFullName)
ws.Environment("Process").Item("PATH") = ws.Environment("Process").Item("PATH") & ";C:\Users\Administrator\.workbuddy\binaries\node\versions\22.22.2"
ws.Run "cmd /c npm start", 0, False
