# Prints the states of the V8 inline cache at the read of the property x in the function sumX of node/shapes.js.
# The input is a log of node --log-ic, and the variable script holds the absolute path of node/shapes.js.
# An event belongs to sumX when its address lies in one of the code objects that V8 made for sumX.
BEGIN { FS = "," }

function hex(text,  n, i) {
  n = 0
  text = tolower(substr(text, 3))
  for (i = 1; i <= length(text); i++) n = n * 16 + index("0123456789abcdef", substr(text, i, 1)) - 1
  return n
}

$1 == "code-creation" && index($7, "sumX " script ":") == 1 { low[++codes] = hex($5); high[codes] = hex($5) + $6 }

$1 == "LoadIC" && $9 == "x" {
  at = hex($2)
  for (c = 1; c <= codes; c++) {
    if (at >= low[c] && at < high[c]) {
      print "  arr[i].x: " $6 " -> " $7
      break
    }
  }
}
