-- Dock app for the local server: opening it starts the server and shows the page,
-- dropping a file on its icon shares that file, quitting it stops the server.
property serverPort : 43128
property appTitle : "AnyDrop"

on launcher(arguments)
	set scriptPath to (POSIX path of (path to me)) & "Contents/Resources/launch.sh"
	return do shell script (quoted form of scriptPath) & " " & serverPort & " " & arguments
end launcher

on ensureServer()
	try
		launcher("start")
		return true
	on error message
		display dialog message buttons {"OK"} default button 1 with title appTitle with icon caution
		return false
	end try
end ensureServer

on run
	if ensureServer() then launcher("show")
end run

on reopen
	if ensureServer() then launcher("show")
end reopen

on open droppedItems
	if not ensureServer() then return
	try
		launcher("share " & quoted form of (POSIX path of (item 1 of droppedItems)))
	on error message
		display dialog message buttons {"OK"} default button 1 with title appTitle with icon caution
		return
	end try
	launcher("show if-closed")
end open

on quit
	try
		launcher("stop")
	end try
	continue quit
end quit
