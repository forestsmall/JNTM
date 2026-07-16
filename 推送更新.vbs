' JNTM桌面宠物 - GitHub 更新推送脚本
' 双击后弹出输入框填写更新说明，自动提交并推送到 GitHub

Set objShell = CreateObject("WScript.Shell")
Set objFSO = CreateObject("Scripting.FileSystemObject")

' 获取脚本所在目录（等同于 bat 的 %~dp0）
strDir = objFSO.GetParentFolderName(WScript.ScriptFullName)

' 弹出输入框让用户填写更新说明
strMsg = InputBox("请输入本次更新的说明：" & vbCrLf & vbCrLf & "（留空则使用默认描述）", "JNTM 推送更新", "更新项目代码")

If IsEmpty(strMsg) Then
    ' 用户点击了取消
    WScript.Quit
End If

If Trim(strMsg) = "" Then
    strMsg = "更新项目代码"
End If

' 构建 Git 命令
strCmd = "cd /d """ & strDir & """ && git add . && git commit -m """ & strMsg & """ && git push"

' 执行（隐藏窗口）
objShell.Run "cmd /c " & strCmd, 0, False
