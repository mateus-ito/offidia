local m = require("offidia")
m.setup({ cli = vim.fn.getcwd() .. "/offidia.js" })
local file = vim.fn.tempname() .. ".html"
local pages = {
  { id = "p1", title = "First", blocks = { { id = "b", type = "page", page = "p2" } } },
  { id = "p2", title = "Second", blocks = { { id = "a", type = "p", html = "Hello" } } },
}
local function disk()
  vim.fn.writefile({
    '<script type="application/offidia+json" id="offidia-doc">' .. vim.json.encode({
      format = "offidia/notes",
      version = 1,
      pages = pages,
      emojis = { { name = "teamlogo", src = "asset:teamlogo" } },
    }) .. "</script>",
  }, file)
end
for _, how in ipairs({ "side", "center", "full" }) do
  table.insert(pages[1].blocks, {
    id = how,
    type = "button",
    label = "Open",
    actions = { { type = "open", target = "page", page = "p2", how = how } },
  })
end
table.insert(pages[1].blocks, {
  id = "icon",
  type = "button",
  actions = { { type = "icon", icon = "📎" } },
})
disk()
vim.env.OFFIDIA_FILE = file
vim.api.nvim_feedkeys(vim.keycode("<leader>on"), "mx", false)
local picker = vim.api.nvim_get_current_buf()
assert(vim.bo.buftype == "terminal" and vim.api.nvim_win_get_config(0).relative == "editor")
assert(vim.wait(3000, function()
  return table.concat(vim.api.nvim_buf_get_lines(picker, 0, -1, false)):find("First")
end))
vim.api.nvim_chan_send(vim.b.terminal_job_id, "Fir")
local function filtered()
  return vim.bo.buftype == "terminal"
    and table.concat(vim.api.nvim_buf_get_lines(0, 0, -1, false)):find("1/2")
end
assert(vim.wait(3000, filtered))
vim.cmd("colorscheme desert")
assert(
  vim.wait(4000, function()
    return vim.api.nvim_get_current_buf() ~= picker and filtered()
  end),
  "colorscheme change should restore the filtered picker"
)
vim.api.nvim_chan_send(vim.b.terminal_job_id, "\r")
assert(vim.wait(4000, function()
  return vim.bo.buftype == "acwrite"
end))
local a = vim.api.nvim_get_current_buf()
vim.fn.search("#p/p2")
vim.cmd("normal gf")
local b = vim.api.nvim_get_current_buf()
assert(a ~= b)
vim.cmd("edit!")
assert(vim.fn.getline(7) == "Hello", "reload")

vim.cmd('execute "normal! \\<C-o>"')
assert(vim.api.nvim_get_current_buf() == a, "back")
vim.api.nvim_feedkeys(vim.keycode("<C-i>"), "nx", false)
assert(vim.api.nvim_get_current_buf() == b, "forward")
vim.cmd("buffer " .. a)
local function press(line)
  vim.api.nvim_win_set_cursor(0, { line, 0 })
  vim.api.nvim_feedkeys(vim.keycode("<CR>"), "mx", false)
end
local warnings = {}
local original_notify = vim.notify
vim.notify = function(message)
  table.insert(warnings, message)
end
local button = vim.fn.getline(8)
vim.cmd("8delete _")
vim.fn.append("$", "Keep this edit")
vim.cmd.write()
assert(vim.fn.getline(8) == button and vim.fn.getline("$") == "Keep this edit")
assert(not vim.bo.modified and table.concat(vim.fn.readfile(file)):find("Keep this edit"))
vim.fn.append("$", button)
vim.cmd.write()
assert(vim.fn.getline("$") == "Keep this edit" and not vim.bo.modified)
assert(#warnings == 2 and warnings[1]:find("editing buttons"))
-- A second validation failure must leave the corrected text editable.
vim.cmd("8delete _")
vim.fn.append("$", { "Retry this edit", "```" })
assert(not pcall(vim.cmd.write))
assert(vim.bo.modified and vim.fn.getline(8) == button)
assert(vim.fn.getline("$") == "```" and not table.concat(vim.fn.readfile(file)):find("Retry this edit"))
vim.cmd("$delete _")
vim.cmd.write()
assert(not vim.bo.modified and table.concat(vim.fn.readfile(file)):find("Retry this edit"))
assert(#warnings == 2, "retry should not repeat the button warning")
vim.notify = original_notify
press(8)
assert(vim.api.nvim_get_current_buf() == b and vim.fn.winnr("$") == 2, "side split")
vim.cmd.close()
press(9)
assert(vim.api.nvim_get_current_buf() == b and vim.api.nvim_win_get_config(0).relative == "editor", "float")
vim.cmd.close()
press(11)
assert(vim.fn.getline(3) == "icon: 📎", "action refresh")
press(10)
assert(vim.api.nvim_get_current_buf() == b and vim.fn.winnr("$") == 1, "full page")
local notices = {}
vim.notify = function(msg)
  table.insert(notices, msg)
end
vim.api.nvim_feedkeys(vim.keycode("7GA [[Frs<CR>!<Esc>"), "mx", false)
assert(vim.fn.getline(7) == "Hello [First](#p/p1)!")
vim.cmd.write()
assert(vim.fn.getline(7) == "Hello [First](#p/p1)!")
vim.api.nvim_feedkeys(vim.keycode("7GA[[Sec<Esc><Esc>"), "mx", false)
assert(vim.fn.getline(7) == "Hello [First](#p/p1)!")
vim.cmd("%delete _")
vim.cmd.write()
assert(vim.fn.getline(2) == "title: Second" and vim.fn.getline(7) == "")
assert(#notices == 0)
vim.api.nvim_feedkeys(vim.keycode("3GA[[teamlogo<CR><Esc>"), "mx", false)
vim.cmd.write()
assert(vim.fn.getline(3) == "icon: asset:teamlogo")
vim.api.nvim_feedkeys(vim.keycode("3GA[[remove<Esc><Esc>"), "mx", false)
assert(vim.fn.getline(3) == "icon: asset:teamlogo")
vim.api.nvim_feedkeys(vim.keycode("3GA[[remove<CR><Esc>"), "mx", false)
vim.cmd.write()
assert(vim.fn.getline(3) == 'icon: ""')
vim.fn.setline(7, "Saved")
vim.cmd.write()
assert(table.concat(vim.fn.readfile(file)):find("Saved"))
pages[2].blocks[1].html = "External"
disk()
assert(
  vim.wait(4000, function()
    return vim.fn.getline(7) == "External"
  end),
  "external"
)
vim.notify = function(msg)
  if msg:find("Unsaved edits preserved") then
    vim.g.warned = true
  end
end
vim.cmd("7s/External/Local/")
pages[2].blocks[1].html = "Conflict"
disk()
assert(vim.wait(3500, function()
  return vim.g.warned
end))
assert(vim.fn.getline(7) == "Local")
assert(not pcall(vim.cmd.write))
vim.cmd.OffidiaDiff()
vim.cmd.OffidiaResolve()
assert(table.concat(vim.fn.readfile(file)):find("Local"))
vim.fn.delete(file)
print("ok")
