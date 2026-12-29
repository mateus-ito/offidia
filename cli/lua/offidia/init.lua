local M = {}
local api = vim.api
local properties = require("offidia.properties")
local notes, stamps = {}, {}
local timer, picker
local cli = "offidia"

local function notify(msg)
  vim.notify("Offidia: " .. msg, vim.log.levels.WARN)
end

local function request(file, pages, callback)
  local function decode(result)
    if result.code ~= 0 then
      error(vim.trim(result.stderr), 0)
    end
    return vim.json.decode(result.stdout)
  end
  local args = { cli, "nvim" }
  local opts = { stdin = vim.json.encode({ file = file, pages = pages }), text = true }
  if callback then
    vim.system(
      args,
      opts,
      vim.schedule_wrap(function(result)
        local ok, data = pcall(decode, result)
        callback(ok and data or nil, not ok and tostring(data) or nil)
      end)
    )
    return
  end
  local data = decode(vim.system(args, opts):wait())[1]
  if data.error then
    error("Offidia: " .. data.error, 0)
  end
  return data
end

local function lines(text)
  return vim.split(text:gsub("\n$", ""), "\n", { plain = true })
end

local function replace_text(buf, text)
  local content = lines(text)
  if not vim.deep_equal(content, api.nvim_buf_get_lines(buf, 0, -1, false)) then
    local views = {}
    for _, win in ipairs(vim.fn.win_findbuf(buf)) do
      views[win] = api.nvim_win_call(win, vim.fn.winsaveview)
    end
    api.nvim_buf_set_lines(buf, 0, -1, false, content)
    for win, view in pairs(views) do
      api.nvim_win_call(win, function()
        vim.fn.winrestview(view)
      end)
    end
  end
end

local function install(buf, data)
  replace_text(buf, data.text)
  local note = notes[buf]
  note.completions = data.completions
  note.buttons = {}
  for _, button in ipairs(data.buttons or {}) do
    note.buttons[button.line] = true
  end
  note.version, note.conflict, note.reviewed = data.version, nil, nil
  vim.bo[buf].modified = false
end

local function refresh()
  local groups = {}
  for buf, note in pairs(notes) do
    local group = groups[note.file] or { pages = {}, buffers = {} }
    groups[note.file] = group
    table.insert(group.pages, { id = note.id, seed = note.seed })
    table.insert(group.buffers, { buf = buf, note = note, version = note.version })
  end
  for file, group in pairs(groups) do
    -- Poll the path, not the inode. Both the browser and CLI replace files.
    local stat = vim.uv.fs_stat(file)
    local stamp = stat and table.concat({ stat.ino, stat.size, stat.mtime.sec, stat.mtime.nsec }, ":")
      or "missing"
    if not stamps[file] or stamps[file].stamp ~= stamp then
      group.stamp = stamp
      stamps[file] = group
      request(file, group.pages, function(results, err)
        if stamps[file] ~= group then
          return
        end
        for i, item in ipairs(group.buffers) do
          local buf, note = item.buf, item.note
          if notes[buf] == note and api.nvim_buf_is_loaded(buf) and note.version == item.version then
            local data = results and results[i]
            local problem = err or data.error
            if not problem and data.version ~= note.version and vim.bo[buf].modified then
              problem = "Unsaved edits preserved in " .. api.nvim_buf_get_name(buf) .. ". Use :OffidiaDiff"
            end
            if problem then
              if note.conflict ~= problem then
                notify(problem)
              end
              note.conflict = problem
            elseif data.version ~= note.version then
              install(buf, data)
            else
              note.conflict = nil
            end
          end
        end
      end)
    end
  end
end

local function follow(mouse)
  local line = api.nvim_get_current_line()
  local col = api.nvim_win_get_cursor(0)[2] + 1
  local first
  for start, id, stop in line:gmatch("()%[.-%]%(%#p/([^)]+)%)()") do
    first = first or id
    if col >= start and col < stop then
      return M.open(notes[api.nvim_get_current_buf()].file, vim.uri_decode(id))
    end
  end
  if not mouse and first then
    M.open(notes[api.nvim_get_current_buf()].file, vim.uri_decode(first))
  end
end

local function show(buf, how)
  if how == "side" then
    api.nvim_open_win(buf, true, { split = "right", win = 0 })
  elseif how == "center" then
    local w, h = math.floor(vim.o.columns * 0.8), math.floor(vim.o.lines * 0.8)
    api.nvim_open_win(buf, true, {
      relative = "editor",
      width = w,
      height = h,
      row = math.floor((vim.o.lines - h) / 2) - 1,
      col = math.floor((vim.o.columns - w) / 2) - 1,
      border = "rounded",
    })
  else
    vim.cmd("hide buffer " .. buf)
  end
end

local function press(buf)
  local note = notes[buf]
  local line = api.nvim_win_get_cursor(0)[1]
  if not note.buttons[line] and not api.nvim_get_current_line():find("^▶ ") then
    return follow(false)
  end
  if vim.bo[buf].modified or note.seed then
    return notify("Save this page before running a button")
  end
  if not note.buttons[line] then
    return
  end
  local action = { line = line, approved = 0, dirty = {} }
  for other, item in pairs(notes) do
    if item.file == note.file and vim.bo[other].modified then
      table.insert(action.dirty, item.id)
    end
  end
  local result
  repeat
    result = request(note.file, { { id = note.id, base = note.version, button = action } })
    if result.prompt then
      local p = result.prompt
      local labels = p.cancel:gsub("%c", " ") .. "\n" .. p.ok:gsub("%c", " ")
      labels = labels:gsub("&", "&&")
      if vim.fn.confirm(p.body, labels, 1) ~= 2 then
        return
      end
      action.revision = result.revision
      action.approved = action.approved + 1
    end
  until not result.prompt
  if result.buffer then
    install(buf, result.buffer)
    stamps[note.file] = nil
    refresh()
  end
  if result.skipped > 0 then
    notify(result.skipped .. " empty or unavailable button step(s) skipped")
  end
  for _, url in ipairs(result.urls) do
    if vim.fn.confirm("Open external link?\n" .. url, "&Cancel\n&Open", 1) == 2 then
      local _, err = vim.ui.open(url)
      if err then
        notify(err)
      end
    end
  end
  if type(result.open) == "table" then
    M.open(note.file, result.open.id, nil, result.open.how)
  end
end

function M.open(file, id, seed, how)
  file = vim.uv.fs_realpath(file) or file
  for buf, note in pairs(notes) do
    if note.file == file and note.id == id then
      show(buf, how)
      refresh()
      return
    end
  end
  local data = request(file, { { id = id, seed = seed } })
  local buf = api.nvim_create_buf(true, false)
  local name = "offidia://" .. vim.fn.sha256(file):sub(1, 12) .. "/" .. vim.uri_encode(id, "rfc3986")
  api.nvim_buf_set_name(
    buf,
    name .. "/" .. vim.uri_encode(data.title ~= "" and data.title or "Untitled", "rfc3986") .. ".md"
  )
  local note = { file = file, id = id, seed = seed }
  notes[buf] = note
  local bo = vim.bo[buf]
  bo.buftype, bo.bufhidden, bo.swapfile, bo.undofile, bo.modeline = "acwrite", "hide", false, false, false
  vim.b[buf].autoformat = false
  local undo = bo.undolevels
  bo.undolevels = -1
  install(buf, data)
  bo.undolevels = undo
  bo.filetype = "markdown"
  require("offidia.links").attach(buf, { cli, "nvim" }, file)
  properties.attach(buf, note)
  api.nvim_create_autocmd("BufWriteCmd", {
    buffer = buf,
    callback = function()
      local result = properties.write(buf, function(input, approved)
        return request(file, {
          { id = id, seed = note.seed, base = note.version, input = input, approvedOptions = approved },
        })
      end)
      if not result then return end
      local message = "Neovim doesn't support editing buttons yet. Original buttons restored."
      if result.saveError then
        replace_text(buf, result.corrected)
        vim.bo[buf].modified = true
        error("Offidia: " .. message .. " Still unsaved. " .. result.saveError, 0)
      end
      note.seed = nil
      install(buf, result)
      if result.repaired then
        notify(message .. " Other edits saved.")
      end
      stamps[file] = nil
      refresh()
    end,
  })
  api.nvim_create_autocmd("BufReadCmd", {
    buffer = buf,
    callback = function()
      install(buf, request(file, { { id = id, seed = note.seed } }))
    end,
  })
  api.nvim_create_autocmd("BufDelete", {
    buffer = buf,
    once = true,
    callback = function()
      notes[buf] = nil
      stamps[file] = nil
      if not next(notes) then
        vim.fn.timer_stop(timer)
        timer = nil
      end
    end,
  })
  api.nvim_buf_create_user_command(buf, "OffidiaReload", function(cmd)
    if bo.modified and not cmd.bang then
      error("Use :OffidiaReload! to discard your changes")
    end
    install(buf, request(file, { { id = id, seed = note.seed } }))
  end, { bang = true })
  api.nvim_buf_create_user_command(buf, "OffidiaDiff", function()
    local disk = request(file, { { id = id, seed = note.seed } })
    local other = api.nvim_create_buf(false, true)
    api.nvim_buf_set_lines(other, 0, -1, false, lines(disk.text))
    vim.bo[other].bufhidden, vim.bo[other].modifiable, vim.bo[other].filetype = "wipe", false, "markdown"
    vim.cmd("diffthis")
    vim.cmd("vsplit")
    api.nvim_win_set_buf(0, other)
    vim.cmd("diffthis")
    note.reviewed = disk.version
    vim.cmd("wincmd p")
  end, {})
  api.nvim_buf_create_user_command(buf, "OffidiaResolve", function()
    if not note.reviewed then
      error("Compare with :OffidiaDiff first")
    end
    local old = note.version
    note.version, note.reviewed = note.reviewed, nil
    local ok, err = pcall(vim.cmd.write)
    if not ok then
      note.version = old
      error(err, 0)
    end
  end, {})
  vim.keymap.set("n", "gf", function()
    follow(false)
  end, { buffer = buf, desc = "Open Offidia link" })
  vim.keymap.set("n", "<CR>", function()
    local ok, err = pcall(press, buf)
    if not ok then
      notify(tostring(err))
    end
  end, { buffer = buf, desc = "Run Offidia button or open link" })
  vim.keymap.set("n", "<LeftMouse>", function()
    return "<LeftMouse><Cmd>lua require('offidia').click()<CR>"
  end, { buffer = buf, expr = true })
  if not timer then
    timer = vim.fn.timer_start(1000, refresh, { ["repeat"] = -1 })
  end
  show(buf, how)
  if seed and seed.title == "" then
    api.nvim_win_set_cursor(0, { 2, 0 })
  end
end

function M.click()
  if notes[api.nvim_get_current_buf()] then
    follow(true)
  end
end

function M.pick(switch, resume)
  if picker and api.nvim_win_is_valid(picker) then
    return
  end
  if vim.fn.executable(cli) == 0 then
    return notify("Install the Offidia CLI first")
  end
  local origin = api.nvim_get_current_win()
  local buf = api.nvim_create_buf(false, true)
  local w, h = math.floor(vim.o.columns * 0.9), math.floor(vim.o.lines * 0.8)
  local win = api.nvim_open_win(buf, true, {
    relative = "editor",
    style = "minimal",
    width = w,
    height = h,
    row = math.floor((vim.o.lines - h) / 2),
    col = math.floor((vim.o.columns - w) / 2),
  })
  picker = win
  vim.bo[buf].bufhidden = "wipe"
  local path = vim.fn.tempname()
  local args = { cli, "pick", path }
  if resume and resume.file then
    vim.list_extend(args, { "-f", resume.file })
  elseif switch then
    table.insert(args, "--switch")
  end
  local theme_event
  local job = vim.fn.termopen(args, {
    env = { OFFIDIA_PICKER_QUERY = resume and resume.refresh or "" },
    on_exit = vim.schedule_wrap(function(_, code)
      if theme_event then
        api.nvim_del_autocmd(theme_event)
      end
      local output = api.nvim_buf_is_valid(buf)
          and table.concat(api.nvim_buf_get_lines(buf, 0, -1, false), " ")
        or ""
      if api.nvim_win_is_valid(win) then
        if api.nvim_get_current_win() == win then
          vim.cmd("stopinsert")
        end
        api.nvim_win_close(win, true)
      end
      if code ~= 0 and output ~= "" then
        notify(vim.trim(output))
      end
      if vim.fn.filereadable(path) == 0 then
        return
      end
      local selection = vim.fn.readfile(path)[1]
      vim.fn.delete(path)
      if not api.nvim_win_is_valid(origin) then
        return
      end
      api.nvim_set_current_win(origin)
      local item = vim.json.decode(selection)
      if item.refresh ~= nil then
        M.pick(not item.file, item)
      else
        M.open(item.file, item.id, item.seed)
      end
    end),
  })
  -- RGB terminal buffers snapshot terminal_color_* at TermOpen.
  theme_event = api.nvim_create_autocmd("ColorScheme", {
    once = true,
    callback = function()
      theme_event = nil
      if api.nvim_win_is_valid(win) and api.nvim_buf_is_valid(buf) then
        pcall(api.nvim_chan_send, job, "\27[24~") -- F12, return the query without choosing a page
      end
    end,
  })
  vim.cmd("startinsert")
end

function M.setup(opts)
  opts = opts or {}
  cli = opts.cli or cli
  api.nvim_create_user_command("Offidia", function(cmd)
    M.pick(cmd.bang)
  end, { bang = true })
  if opts.key ~= false then
    vim.keymap.set("n", opts.key or "<leader>on", function()
      M.pick(false)
    end, { desc = "Offidia notes" })
  end
end

return M
