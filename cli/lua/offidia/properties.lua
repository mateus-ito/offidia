local M = {}
local api = vim.api

-- Recognize the block mapping emitted by the CLI, including block list items
-- and inline lists. Leave parsing and final validation to the YAML reader.
local function context(fields)
  local col = api.nvim_win_get_cursor(0)[2]
  local line = api.nvim_get_current_line()
  if not line:find("^  ") or vim.fn.getline(1) ~= "---" then
    return
  end
  local before, after = line:sub(1, col), line:sub(col + 1)
  local item = before:match("^    %-%s+()")
  local keyline = item and vim.fn.getline(vim.fn.search([[^  \S]], "bnW")) or before
  local field, start
  for key, spec in pairs(fields) do
    local prefix = "  " .. key .. ":"
    if keyline == prefix or vim.startswith(keyline, prefix .. " ") then
      field, start = spec, #prefix + 1
      break
    end
  end
  if not field or vim.fn.getline(vim.fn.search([[^\S]], "bnW")) ~= "properties:"
    or vim.fn.search("^---$", "bnW") ~= 1 then
    return
  end
  local at_end = after:match("^%s*$")
  if item then
    if field.multi and at_end then
      return field, item, false
    end
    return
  end
  start = before:match("^%s+()", start)
  if not start then return end
  if field.multi and before:sub(start, start) == "[" then
    if at_end or after:match("^%s*[,%]]") then
      local entry = before:match(".*,%s*()", start + 1) or before:match("^%s*()", start + 1)
      return field, entry, false
    end
  elseif at_end then
    return field, start, field.multi
  end
end

local function complete(buf, fields)
  if api.nvim_get_current_buf() ~= buf or vim.fn.mode() ~= "i" or vim.fn.pumvisible() == 1 then
    return
  end
  local field, start, wrap = context(fields)
  if not field then return end
  local value = api.nvim_get_current_line():sub(start, api.nvim_win_get_cursor(0)[2])
  local query = vim.fn.tolower(value)
  local matches = {}
  for _, item in ipairs(field.items) do
    local word = wrap and "[" .. item.word .. "]" or item.word
    if vim.startswith(vim.fn.tolower(item.abbr), query) or vim.startswith(vim.fn.tolower(word), query) then
      table.insert(matches, { word = word, abbr = item.abbr, icase = 1 })
    end
  end
  if #matches > 0 and not (#matches == 1 and matches[1].word == value) then
    -- Never replace a typed prefix just because the menu opened.
    -- completeopt was global until Neovim 0.11.
    local opts = vim.fn.has("nvim-0.11") == 1 and vim.bo[buf] or vim.o
    local previous = opts.completeopt
    opts.completeopt = "menuone,noselect"
    local ok, err = pcall(vim.fn.complete, start, matches)
    opts.completeopt = previous
    if not ok then error(err) end
  end
end

function M.attach(buf, note)
  -- Blink and LazyVim honor this buffer flag. Keep unrelated words and
  -- snippets out of option fields even when the prefix has no matches.
  local paused, previous
  api.nvim_create_autocmd({ "InsertEnter", "CursorMovedI", "InsertLeave", "BufLeave" }, {
    buffer = buf,
    callback = function(event)
      local editing = event.event == "InsertEnter" or event.event == "CursorMovedI"
      local fields = note.completions
      if editing and fields and next(fields) and context(fields) then
        if not paused then
          paused, previous = true, vim.b[buf].completion
          vim.b[buf].completion = false
        end
      elseif paused then
        vim.b[buf].completion = previous
        paused = false
      end
    end,
  })

  -- Accepting or dismissing a menu can itself fire TextChangedI.
  local finished
  api.nvim_create_autocmd("CompleteDone", {
    buffer = buf,
    callback = function()
      finished = api.nvim_buf_get_changedtick(buf)
    end,
  })
  api.nvim_create_autocmd({ "InsertEnter", "TextChangedI" }, {
    buffer = buf,
    callback = function(event)
      if event.event == "TextChangedI" and finished == api.nvim_buf_get_changedtick(buf) then
        return
      end
      if note.completions and next(note.completions) then
        vim.schedule(function() complete(buf, note.completions) end)
      end
    end,
  })
end

local function confirm(options)
  local lines = { "Add these options and save?" }
  for _, pair in ipairs(options) do
    table.insert(lines, "  " .. pair[1]:gsub("%c", " ") .. ": " .. vim.json.encode(pair[2]))
  end
  table.insert(lines, "Enter to add and save, Esc to cancel")
  api.nvim_echo({ { table.concat(lines, "\n"), "Question" } }, false, {})
  local key = vim.fn.getcharstr()
  vim.cmd.redraw()
  return key == "\r" or key == "\n"
end

function M.write(buf, save)
  local tick = api.nvim_buf_get_changedtick(buf)
  local input = table.concat(api.nvim_buf_get_lines(buf, 0, -1, false), "\n") .. "\n"
  local result = save(input)
  if not result.newOptions then return result, input end
  if not confirm(result.newOptions) then
    vim.bo[buf].modified = true
    return
  end
  if tick ~= api.nvim_buf_get_changedtick(buf) then
    error("Offidia: Buffer changed during confirmation. Try again", 0)
  end
  return save(input, result.newOptions), input
end

return M
