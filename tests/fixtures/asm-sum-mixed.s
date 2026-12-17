+0x0: nop 
+0x4: sub x9, sp, #0x14, lsl #12
+0x8: str xzr, [x9]
+0xc: sub sp, sp, #0x30
+0x10: stp x29, x30, [sp, #0x20]
+0x14: ldr w8, #+0x1cc
+0x18: ldr w9, [x28, #0x20]
+0x1c: cmp x8, x9
+0x20: b.ne #+0x1b8
+0x24: ldr w16, [x1, #0xc]  ; implicit exception: dispatches to +0x198
+0x28: sub w10, w16, #1
+0x2c: mov x0, xzr
+0x30: cbz w16, #+0x164
+0x34: cmp w10, w16
+0x38: b.hs #+0x17c
+0x3c: ldr x12, [x1, #0x10]
+0x40: mov w11, #1
+0x44: mov x2, #0x8ccd
+0x48: movk x2, #0xed55, lsl #16
+0x4c: movk x2, #0xafd7, lsl #32
+0x50: movk x2, #0xff51, lsl #48
+0x54: mov x8, #0x3e8
+0x58: movk x8, #8, lsl #16
+0x5c: cmp x12, x8
+0x60: b.lt #+0x78
+0x64: lsr x13, x12, #0x21
+0x68: eor x12, x13, x12
+0x6c: mul x12, x12, x2
+0x70: lsr x13, x12, #0x21
+0x74: eor x0, x13, x12
+0x78: cmp w10, #1
+0x7c: b.le #+0x120
+0x80: mov w13, #0x7d0
+0x84: b #+0x100
+0x88: lsr x15, x14, #0x21
+0x8c: eor x14, x15, x14
+0x90: mul x14, x14, x2
+0x94: lsr x15, x14, #0x21
+0x98: eor x14, x15, x14
+0x9c: add x0, x14, x0
+0xa0: add w11, w11, #2
+0xa4: cmp w11, w12
+0xa8: b.ge #+0xf0
+0xac: add x14, x1, w11, sxtw #3
+0xb0: ldp x15, x14, [x14, #0x10]
+0xb4: mov x8, #0x3e8
+0xb8: movk x8, #8, lsl #16
+0xbc: cmp x15, x8
+0xc0: b.lt #+0xdc
+0xc4: lsr x17, x15, #0x21
+0xc8: eor x15, x17, x15
+0xcc: mul x15, x15, x2
+0xd0: lsr x17, x15, #0x21
+0xd4: eor x15, x17, x15
+0xd8: add x0, x15, x0
+0xdc: mov x8, #0x3e8
+0xe0: movk x8, #8, lsl #16
+0xe4: cmp x14, x8
+0xe8: b.ge #+0x88
+0xec: b #+0xa0
+0xf0: ldr x12, [x28, #0x30]  ; ImmutableOopMap {c_rarg1=Oop }
    ;*goto {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.memory.BranchBench::sumIfLargeMixed@44 (line 83)
+0xf4: ldr wzr, [x12]  ;   {poll}
+0xf8: cmp w11, w10
+0xfc: b.ge #+0x120
+0x100: sub w12, w16, w11
+0x104: cmp w10, w11
+0x108: sub w14, w12, #1
+0x10c: csel w14, wzr, w14, lt
+0x110: cmp w14, #0x7d0
+0x114: csel w12, w13, w14, hi
+0x118: add w12, w12, w11
+0x11c: b #+0xac
+0x120: cmp w11, w16
+0x124: b.ge #+0x164
+0x128: add x10, x1, w11, sxtw #3
+0x12c: ldr x10, [x10, #0x10]
+0x130: mov x8, #0x3e8
+0x134: movk x8, #8, lsl #16
+0x138: cmp x10, x8
+0x13c: b.lt #+0x158
+0x140: lsr x12, x10, #0x21
+0x144: eor x10, x12, x10
+0x148: mul x10, x10, x2
+0x14c: lsr x12, x10, #0x21
+0x150: eor x10, x12, x10
+0x154: add x0, x10, x0
+0x158: add w11, w11, #1
+0x15c: cmp w11, w16
+0x160: b.lt #+0x128
+0x164: ldp x29, x30, [sp, #0x20]
+0x168: add sp, sp, #0x30
+0x16c: ldr x8, [x28, #0x28]  ;   {poll_return}
+0x170: cmp sp, x8
+0x174: b.hi #+0x1ac
+0x178: ret 
+0x17c: mov x29, x1
+0x180: str w16, [sp, #4]
+0x184: mov w1, #-0x92
+0x188: bl #<outside>  ; ImmutableOopMap {rfp=Oop }
    ;*if_icmpge {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.memory.BranchBench::sumIfLargeMixed@15 (line 83)
    ;   {runtime_call UncommonTrapBlob}
+0x18c: nop  ;   {post_call_nop}
+0x190: movk xzr, #0x284
+0x194: movk xzr, #0x100
+0x198: mov w1, #-0xa
+0x19c: bl #<outside>  ; ImmutableOopMap {}
    ;*arraylength {reexecute=0 rethrow=0 return_oop=0}
    ; - meetup.memory.BranchBench::sumIfLargeMixed@5 (line 83)
    ;   {runtime_call UncommonTrapBlob}
+0x1a0: nop  ;   {post_call_nop}
+0x1a4: movk xzr, #0x298
+0x1a8: movk xzr, #0x200
+0x1ac: adr x8, #+0x16c  ;   {internal_word}
+0x1b0: str x8, [x28, #0x4c0]
+0x1b4: b #<outside>  ;   {runtime_call SafepointBlob}
+0x1b8: mov x8, #0xc180  ;   {runtime_call Stub::method_entry_barrier}
+0x1bc: movk x8, #0x1dd4, lsl #16
+0x1c0: movk x8, #1, lsl #32
+0x1c4: blr x8
+0x1c8: b #+0x24
+0x1cc: udf #1  ;   {entry_guard}
