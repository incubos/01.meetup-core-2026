+0x0: nop 
+0x4: sub x9, sp, #0x14, lsl #12
+0x8: str xzr, [x9]
+0xc: sub sp, sp, #0x30
+0x10: stp x29, x30, [sp, #0x20]
+0x14: ldr w8, #+0x210
+0x18: ldr w9, [x28, #0x20]
+0x1c: cmp x8, x9
+0x20: b.ne #+0x1fc
+0x24: mov x14, x1
+0x28: ldr w10, [x1, #0xc]  ; implicit exception: dispatches to +0x1dc
+0x2c: sub w11, w10, #1
+0x30: cbz w10, #+0x1b8
+0x34: cmp w11, w10
+0x38: b.hs #+0x1c0
+0x3c: ldr x12, [x1, #0x10]
+0x40: mov x8, #0x3e8
+0x44: movk x8, #8, lsl #16
+0x48: cmp x12, x8
+0x4c: sub w13, w10, #7
+0x50: csel x0, xzr, x12, lt
+0x54: mov w11, #1
+0x58: cmp w13, #1
+0x5c: b.le #+0x170
+0x60: mov w12, #0x1f40
+0x64: sub w15, w10, w11
+0x68: cmp w13, w11
+0x6c: sub w16, w15, #7
+0x70: csel w16, wzr, w16, lt
+0x74: mov w8, #0x1f40
+0x78: cmp w16, w8
+0x7c: csel w16, w12, w16, hi
+0x80: add w15, w16, w11
+0x84: nop 
+0x88: nop 
+0x8c: nop 
+0x90: add x2, x14, w11, sxtw #3
+0x94: ldr x16, [x2, #0x10]
+0x98: add x1, x0, x16
+0x9c: mov x8, #0x3e8
+0xa0: movk x8, #8, lsl #16
+0xa4: cmp x16, x8
+0xa8: ldr x17, [x2, #0x18]
+0xac: csel x16, x0, x1, lt
+0xb0: add x1, x16, x17
+0xb4: mov x8, #0x3e8
+0xb8: movk x8, #8, lsl #16
+0xbc: cmp x17, x8
+0xc0: ldr x0, [x2, #0x20]
+0xc4: csel x16, x16, x1, lt
+0xc8: add x1, x16, x0
+0xcc: mov x8, #0x3e8
+0xd0: movk x8, #8, lsl #16
+0xd4: cmp x0, x8
+0xd8: ldr x17, [x2, #0x28]
+0xdc: csel x16, x16, x1, lt
+0xe0: add x1, x16, x17
+0xe4: mov x8, #0x3e8
+0xe8: movk x8, #8, lsl #16
+0xec: cmp x17, x8
+0xf0: ldr x0, [x2, #0x30]
+0xf4: csel x16, x16, x1, lt
+0xf8: add x1, x16, x0
+0xfc: mov x8, #0x3e8
+0x100: movk x8, #8, lsl #16
+0x104: cmp x0, x8
+0x108: ldr x17, [x2, #0x38]
+0x10c: csel x16, x16, x1, lt
+0x110: add x1, x16, x17
+0x114: mov x8, #0x3e8
+0x118: movk x8, #8, lsl #16
+0x11c: cmp x17, x8
+0x120: ldr x0, [x2, #0x40]
+0x124: csel x16, x16, x1, lt
+0x128: add x1, x16, x0
+0x12c: mov x8, #0x3e8
+0x130: movk x8, #8, lsl #16
+0x134: cmp x0, x8
+0x138: ldr x17, [x2, #0x48]
+0x13c: csel x16, x16, x1, lt
+0x140: add x0, x16, x17
+0x144: mov x8, #0x3e8
+0x148: movk x8, #8, lsl #16
+0x14c: cmp x17, x8
+0x150: add w11, w11, #8
+0x154: csel x0, x16, x0, lt
+0x158: cmp w11, w15
+0x15c: b.lt #+0x90
+0x160: ldr x15, [x28, #0x30]  ; ImmutableOopMap {r14=Oop }
    ;*goto {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.memory.BranchBench::sumIfLarge@41 (line 73)
+0x164: ldr wzr, [x15]  ;   {poll}
+0x168: cmp w11, w13
+0x16c: b.lt #+0x64
+0x170: cmp w11, w10
+0x174: b.ge #+0x1a0
+0x178: add x12, x14, w11, sxtw #3
+0x17c: ldr x12, [x12, #0x10]
+0x180: add x13, x0, x12
+0x184: mov x8, #0x3e8
+0x188: movk x8, #8, lsl #16
+0x18c: cmp x12, x8
+0x190: add w11, w11, #1
+0x194: csel x0, x0, x13, lt
+0x198: cmp w11, w10
+0x19c: b.lt #+0x178
+0x1a0: ldp x29, x30, [sp, #0x20]
+0x1a4: add sp, sp, #0x30
+0x1a8: ldr x8, [x28, #0x28]  ;   {poll_return}
+0x1ac: cmp sp, x8
+0x1b0: b.hi #+0x1f0
+0x1b4: ret 
+0x1b8: mov x0, xzr
+0x1bc: b #+0x1a0
+0x1c0: mov w1, #-0x92
+0x1c4: mov x29, x14
+0x1c8: str w10, [sp, #4]
+0x1cc: bl #<outside>  ; ImmutableOopMap {rfp=Oop }
    ;*if_icmpge {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.memory.BranchBench::sumIfLarge@15 (line 73)
    ;   {runtime_call UncommonTrapBlob}
+0x1d0: nop  ;   {post_call_nop}
+0x1d4: movk xzr, #0x2c8
+0x1d8: movk xzr, #0x100
+0x1dc: mov w1, #-0xa
+0x1e0: bl #<outside>  ; ImmutableOopMap {}
    ;*arraylength {reexecute=0 rethrow=0 return_oop=0}
    ; - meetup.memory.BranchBench::sumIfLarge@5 (line 73)
    ;   {runtime_call UncommonTrapBlob}
+0x1e4: nop  ;   {post_call_nop}
+0x1e8: movk xzr, #0x2dc
+0x1ec: movk xzr, #0x200
+0x1f0: adr x8, #+0x1a8  ;   {internal_word}
+0x1f4: str x8, [x28, #0x4c0]
+0x1f8: b #<outside>  ;   {runtime_call SafepointBlob}
+0x1fc: mov x8, #0xc180  ;   {runtime_call Stub::method_entry_barrier}
+0x200: movk x8, #0x1e54, lsl #16
+0x204: movk x8, #1, lsl #32
+0x208: blr x8
+0x20c: b #+0x24
+0x210: udf #1  ;   {entry_guard}
+0x214: udf #0
