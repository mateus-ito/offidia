local api = vim.api
local file = vim.env.OFFIDIA_FILE
local standalone = vim.env.OFFIDIA_SESSION ~= nil
if not standalone then
  local plugin = require("offidia")
  plugin.setup({ cli = vim.fn.getcwd() .. "/offidia.js" })
  plugin.open(file, "row")
end

-- Let Neovim process real Insert-mode changes and popup navigation between keys.
local function type_keys(keys)
  api.nvim_input(vim.keycode(keys))
  coroutine.yield()
end

local function test()
  local original = vim.fn.readfile(file)
  local function edit(row, text)
    api.nvim_win_set_cursor(0, { row, 0 })
    type_keys("0f:lC " .. text)
  end
  local function accept(expected)
    assert(vim.fn.pumvisible() == 1, "no menu on " .. api.nvim_get_current_line())
    assert(vim.fn.complete_info().selected == -1, "unexpected automatic selection")
    type_keys("<C-n><C-y><Esc>")
    assert(api.nvim_get_current_line() == expected, api.nvim_get_current_line())
  end
  vim.b.completion = true
  type_keys("6G$ciw")
  assert(vim.fn.pumvisible() == 1 and vim.fn.getline(6) == "  Stage: ")
  assert(vim.b.completion == false, "pause generic completion in option fields")
  type_keys("d")
  type_keys("<C-e>")
  assert(vim.fn.pumvisible() == 0 and vim.fn.getline(6) == "  Stage: d")
  type_keys("o")
  accept("  Stage: Done")
  assert(vim.b.completion == true, "restore generic completion on leaving insert mode")
  type_keys("6G$ciwDesign")
  assert(vim.fn.pumvisible() == 0 and vim.b.completion == false, "no unrelated choices for a new value")
  type_keys("<Esc>")
  vim.fn.setline(6, "  Stage: Done")
  vim.b.completion = nil
  edit(7, "tr")
  accept('  Priority: "true"')
  edit(8, "Bl")
  accept("  Labels: [Blue]")
  edit(8, "[Blue, Re")
  accept("  Labels: [Blue, Red")
  type_keys("A]<Esc>")
  edit(9, "f")
  accept("  Paid: false")
  edit(10, "Do")
  assert(vim.fn.pumvisible() == 0 and vim.b.completion == nil)
  type_keys("<Esc>")
  vim.cmd.write()
  assert(not vim.bo.modified)
  assert(not vim.deep_equal(original, vim.fn.readfile(file)))

  -- Standalone saves preserve the user's inline list. Switch it to block form.
  if standalone then
    assert(vim.fn.getline(8) == "  Labels: [Blue, Red]")
    vim.fn.setline(8, "  Labels:")
    vim.fn.append(8, { "    - Blue", "    - Red" })
  end
  type_keys("10G0f-lC Bl")
  accept("    - Blue")
  type_keys("GA<CR>properties:<CR>  Stage: D")
  assert(vim.fn.pumvisible() == 0, "body completion")
  type_keys("<Esc>")

  local saved = vim.fn.readfile(file)
  vim.fn.setline(6, "  Stage: In review")
  vim.fn.setline(7, "  Priority: Urgent")
  vim.fn.setline(10, "    - Green")
  local draft = api.nvim_buf_get_lines(0, 0, -1, false)
  api.nvim_feedkeys(vim.keycode("<Esc>"), "n", false)
  vim.cmd.wq()
  assert(vim.bo.modified and vim.deep_equal(saved, vim.fn.readfile(file)))
  assert(vim.deep_equal(draft, api.nvim_buf_get_lines(0, 0, -1, false)))
  if standalone then
    assert(vim.fn.filereadable(vim.env.OFFIDIA_SESSION .. "/recovery.md") == 0)
  end
  api.nvim_feedkeys(vim.keycode("<CR>"), "n", false)
  vim.cmd.write()
  assert(not vim.bo.modified and vim.fn.getline(6) == "  Stage: In review")
  edit(6, "in")
  accept("  Stage: In review")
end

local runner = coroutine.create(test)
local function resume()
  local ok, err = coroutine.resume(runner)
  if not ok then
    print(debug.traceback(runner, err))
    vim.cmd("cquit")
  elseif coroutine.status(runner) == "dead" then
    vim.cmd("qa!")
  else
    vim.defer_fn(resume, 30)
  end
end
vim.schedule(resume)
