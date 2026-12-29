-- Only the temporary Offidia buffer participates in live saves.
local api = vim.api
local buf = api.nvim_get_current_buf()
local dir = vim.env.OFFIDIA_SESSION
local file = api.nvim_buf_get_name(buf)
local session = vim.json.decode(table.concat(vim.fn.readfile(dir .. '/session.json')))
local root = vim.fs.dirname(vim.env.OFFIDIA_LUA)
local properties = dofile(root .. '/lua/offidia/properties.lua')
properties.attach(buf, session)
local current = vim.uri_encode(session.id, 'rfc3986')
local history = {}
local saved = table.concat(api.nvim_buf_get_lines(buf, 0, -1, false), '\n') .. '\n'
vim.bo[buf].buftype = 'acwrite'

local function request(action, input)
  local result = vim.system({ vim.env.OFFIDIA_NODE, vim.env.OFFIDIA_HELPER, action, current },
    { stdin = input, text = true }):wait()
  if result.code ~= 0 then error('Offidia: ' .. vim.trim(result.stderr), 0) end
  return vim.json.decode(result.stdout)
end

local function show(text, position, navigating)
  local lines = vim.split(text:gsub('\n$', ''), '\n', { plain = true })
  saved = text
  local undo = vim.bo[buf].undolevels
  if navigating then vim.bo[buf].undolevels = -1 end
  api.nvim_buf_set_lines(buf, 0, -1, false, lines)
  if navigating then vim.bo[buf].undolevels = undo end
  vim.bo[buf].modified = false
  api.nvim_win_set_cursor(0, { math.min(position[1], #lines), position[2] })
end

api.nvim_create_autocmd('BufReadCmd', {
  buffer = buf,
  callback = function() show(saved, { 1, 0 }, true) end,
})

api.nvim_create_autocmd('BufWriteCmd', {
  buffer = buf,
  callback = function(ev)
    if ev.file ~= file and vim.fn.fnamemodify(ev.file, ':p') ~= file then
      error('Use :w without a filename to save to Offidia')
    end
    local result, input = properties.write(buf, function(text, approved)
      return request('save', vim.json.encode({ input = text, approvedOptions = approved }))
    end)
    if not result then return end
    session.completions = result.completions
    if result.text ~= input then
      show(result.text, api.nvim_win_get_cursor(0), false)
    else
      saved = input
      vim.bo[buf].modified = false
    end
  end,
})

local function navigate(back)
  if vim.bo[buf].modified then return vim.notify('Save with :w first') end
  local last = history[#history]
  local target
  if back then
    if not last then return vim.notify('No previous Offidia page') end
    target = last.id
  else
    target = api.nvim_get_current_line():match('%]%(%#p/([^%)]+)%)')
    if not target then return vim.notify('No Offidia link on this line') end
  end
  local result = request('open', target)
  if back then
    table.remove(history)
  else
    table.insert(history, { id = current, pos = api.nvim_win_get_cursor(0) })
  end
  current = result.id
  session.completions = result.completions
  show(result.text, back and last.pos or { 1, 0 }, true)
end

for _, key in ipairs({ 'gf', '<CR>' }) do
  vim.keymap.set('n', key, function() navigate(false) end, { buffer = buf, desc = 'Open Offidia row' })
end
vim.keymap.set('n', '<BS>', function() navigate(true) end, { buffer = buf, desc = 'Back to Offidia table' })
vim.fn.writefile({}, dir .. '/live')

local links = dofile(root .. '/lua/offidia/links.lua')
links.attach(buf, { vim.env.OFFIDIA_NODE, root .. '/offidia.js', 'nvim' }, session.file)
