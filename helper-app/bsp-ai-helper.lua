-- bsp-ai-helper.lua — start the BSP AI Helper with OBS (hidden) and stop it
-- when OBS closes. Install with Tools > Scripts > + , then pick the helper app in
-- the script's properties. After that the helper appears only in the menu bar or
-- tray, and Live Scripture needs no app started by hand.
--
-- The helper is optional for everything else, so nothing breaks if this script is
-- not installed: the panel simply reports "Helper not connected".

local obs = obslua

local helper_path = ""
local started_by_script = false

local function run(command)
  local handle = io.popen(command)
  if handle then handle:close() end
end

local function launch_helper()
  if helper_path == nil or helper_path == "" then
    obs.script_log(obs.LOG_WARNING, "BSP AI Helper: no helper app path set")
    return
  end
  if package.config:sub(1, 1) == "\\" then
    run('start "" "' .. helper_path .. '" --headless')
  elseif string.match(helper_path, "%.app$") then
    run('open "' .. helper_path .. '" --args --headless')
  else
    run('"' .. helper_path .. '" --headless >/dev/null 2>&1 &')
  end
  started_by_script = true
  obs.script_log(obs.LOG_INFO, "BSP AI Helper: started in the background")
end

local function stop_helper()
  if not started_by_script then return end
  if package.config:sub(1, 1) == "\\" then
    run('taskkill /IM "BSP AI Helper.exe" /F >NUL 2>&1')
  else
    run('pkill -f "BSP AI Helper" >/dev/null 2>&1')
  end
  started_by_script = false
  obs.script_log(obs.LOG_INFO, "BSP AI Helper: stopped with OBS")
end

function script_description()
  return "Starts the BSP AI Helper in the background whenever OBS runs, so Live Scripture needs no second app open."
end

function script_properties()
  local props = obs.obs_properties_create()
  obs.obs_properties_add_path(
    props,
    "helper_path",
    "BSP AI Helper app",
    obs.OBS_PATH_FILE,
    "Applications (*.app, *.exe, *.AppImage);;All files (*.*)",
    nil
  )
  return props
end

function script_defaults(settings)
  obs.obs_data_set_default_string(settings, "helper_path", "")
end

function script_update(settings)
  helper_path = obs.obs_data_get_string(settings, "helper_path")
end

function script_load(settings)
  helper_path = obs.obs_data_get_string(settings, "helper_path")
  launch_helper()
end

function script_unload()
  stop_helper()
end
